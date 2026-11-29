"""#146 zoth-sentinel: static pins + read-only live IPC probe (unit untouched)."""

import importlib.util
import json
import os
import py_compile
import re
import socket
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SENTINEL = (
    REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-sentinel"
)
LIVE_SOCK = "/tmp/zoth-sentinel.sock"


def _load_module():
    from importlib.machinery import SourceFileLoader
    loader = SourceFileLoader("zoth_sentinel_repo", str(SENTINEL))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def test_repo_script_compiles():
    py_compile.compile(str(SENTINEL), doraise=True)


def test_cli_help_and_subcommands_readonly():
    res = subprocess.run(
        ["python3", str(SENTINEL), "--help"],
        capture_output=True, text=True, timeout=15,
    )
    assert res.returncode == 0
    for sub in ("daemon", "status", "diagnose", "purge-zombies",
                "monitor", "heal", "ask", "exec", "set-model"):
        assert sub in res.stdout, f"missing subcommand {sub}"


def test_no_stale_desktop_health_keys():
    src = SENTINEL.read_text(encoding="utf-8")
    for stale in ("picom_running", "xfwm4_running", "xfce4_panel_running"):
        assert stale not in src, f"stale desktop key still referenced: {stale}"
    for live in ("kwin_running", "plasmashell_running"):
        assert src.count(live) >= 2, f"live key {live} must feed producer + consumer"


def test_config_write_is_owner_only_and_shell_avoids_ipc():
    src = SENTINEL.read_text(encoding="utf-8")
    save_fn = src.split("def save_user_config")[1].split("\ndef ")[0]
    assert "os.chmod(CONFIG_PATH_USER, 0o600)" in save_fn
    # shell=True lives ONLY in the documented ring-1 executor, never in IPC/heal.
    assert src.count("shell=True") == 1
    heal_fn = src.split("def trigger_auto_healing")[1].split("\ndef ")[0]
    assert "shell" not in heal_fn
    assert "[HEAL_BIN," in heal_fn
    daemon_sock = src.split("def run_daemon_server")[1].split("\ndef ")[0]
    assert "0o660" in daemon_sock and "0o600" in daemon_sock


def test_standalone_exec_fence_chain_extracts_fenced_command():
    src = SENTINEL.read_text(encoding="utf-8")
    standalone = src.split("def send_ipc_request")[1].split("\ndef ")[0]
    assert standalone.count("```bash") >= 1
    assert 'elif "```sh" in ai_out:' in standalone
    assert "cmd = ai_out.strip()" in standalone


def test_pure_helpers_run_offline():
    mod = _load_module()
    leaks = mod.detect_memory_leaks(threshold_mb=10**9)
    assert isinstance(leaks, list)
    zombies = mod.sweep_zombies(reap=False)
    assert isinstance(zombies, list)
    for z in zombies:
        assert set(("pid", "ppid", "stat", "command", "reaped")) <= set(z)
    telem = mod.get_system_telemetry()
    for key in ("cpu_usage", "ram_percent", "disk_percent",
                "failed_services", "zombies_count", "desktop_health"):
        assert key in telem
    dh = telem["desktop_health"]
    assert set(("x11_active", "kwin_running", "plasmashell_running")) <= set(dh)


def test_save_user_config_chmod_in_sandbox(tmp_path, monkeypatch):
    mod = _load_module()
    target = tmp_path / "sentinel.json"
    monkeypatch.setattr(mod, "CONFIG_PATH_USER", str(target))
    mod.save_user_config({"model": "t", "custom_api_key": "SECRET"})
    assert json.loads(target.read_text())["custom_api_key"] == "SECRET"
    assert oct(os.stat(target).st_mode & 0o777) == "0o600"


def test_live_ipc_status_readonly():
    if not os.path.exists(LIVE_SOCK):
        return  # daemon down: static pins above still guard the audit
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        s.settimeout(10)
        s.connect(LIVE_SOCK)
        s.sendall(json.dumps({"action": "status"}).encode("utf-8"))
        resp = json.loads(s.recv(65536).decode("utf-8"))
    finally:
        s.close()
    assert resp.get("status") == "active"
    telem = resp["telemetry"]
    assert telem["desktop_health"]["kwin_running"] in (True, False)
    assert re.match(r"^\d+\.\d+\.\d+\.\d+$|^[0-9a-f:]+$",
                    telem.get("primary_ip", "127.0.0.1"))
