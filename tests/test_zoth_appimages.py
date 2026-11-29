"""#100 zoth-appimages: installer/CLI guard tests (sudo never touches the live system)."""

from pathlib import Path
import json
import os
import re
import shutil
import stat
import subprocess

REPO = Path(__file__).resolve().parent.parent
APP = REPO / "config" / "includes.chroot" / "opt" / "zoth-appimages"
BIN = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-appimage"

SAFE_ID = re.compile(r"^[A-Za-z0-9._-]+$")


def run(*args, env=None, cwd="/tmp"):
    e = dict(os.environ)
    e.update(env or {})
    return subprocess.run(args, capture_output=True, text=True, check=False, cwd=cwd, env=e)


def test_scripts_pass_bash_syntax_check():
    for script in (APP / "scripts" / "install-appimage.sh", BIN):
        res = run("bash", "-n", str(script))
        assert res.returncode == 0, res.stderr


def test_scripts_are_executable():
    for script in (APP / "scripts" / "install-appimage.sh", BIN):
        assert script.stat().st_mode & stat.S_IXUSR, f"not executable: {script}"


def test_catalog_integrity():
    cat = json.loads((APP / "catalog.json").read_text(encoding="utf-8"))
    assert cat["version"] == "1.1.0"
    assert len(cat["apps"]) == 11, "duplicate beekeeper entry must stay removed"
    assert "beekeeper" not in cat["apps"]
    for key, a in cat["apps"].items():
        assert key == a["id"], f"key/id mismatch: {key}"
        for field in ("id", "filename", "desktop_name", "icon"):
            v = a[field]
            assert SAFE_ID.match(v), f"{key}.{field} unsafe: {v}"
            assert ".." not in v and "/" not in v
        assert "\n" not in a["runner"] and "$(" not in a["runner"] and "`" not in a["runner"]
        url = a["url"]
        assert url.startswith("https://") or url.startswith("local:") or url.startswith("system:"), url
        if url.startswith("system:"):
            assert SAFE_ID.match(url.split(":", 1)[1]), f"bad system pkg: {url}"
    assert cat["apps"]["wireshark"]["url"] == "system:wireshark"


def test_hostile_app_id_blocked_before_any_privileged_call(tmp_path):
    """P0 proof: a quote-breakout id exits 1 with zero sudo invocations."""
    sudo_log = tmp_path / "sudo.log"
    fakebin = tmp_path / "fakebin"
    fakebin.mkdir()
    (fakebin / "sudo").write_text('#!/usr/bin/env bash\necho "$@" >> "$SUDO_LOG"\nexit 0\n')
    (fakebin / "sudo").chmod(0o755)
    env = {"PATH": f"{fakebin}:{os.environ['PATH']}", "SUDO_LOG": str(sudo_log)}
    evil = "x'; touch /tmp/pwned_100; echo '"
    res = run("bash", str(APP / "scripts" / "install-appimage.sh"), evil, env=env)
    assert res.returncode == 1
    assert not sudo_log.exists(), "sudo must never run for a hostile id"
    assert not Path("/tmp/pwned_100").exists()


def _test_registry(tmp_path):
    """Hermetic registry: one local: app + fake sudo passthrough into /tmp."""
    reg = tmp_path / "reg"
    (reg / "scripts").mkdir(parents=True)
    (reg / "icons").mkdir()
    shutil.copy(APP / "scripts" / "install-appimage.sh", reg / "scripts" / "install-appimage.sh")
    payload = tmp_path / "payload.sh"
    payload.write_text('#!/usr/bin/env bash\necho "PAYLOAD-RAN $@"\n')
    payload.chmod(0o755)
    cat = {"version": "9.9.9", "updated": "test", "apps": {
        "tapp": {"id": "tapp", "name": "Test App", "category": "Test",
                 "version": "0.0.1", "url": f"local:{payload}",
                 "filename": "tapp", "runner": str(payload),
                 "icon": "t.svg", "comment": "hermetic fixture",
                 "desktop_name": "tapp.desktop"}}}
    (reg / "catalog.json").write_text(json.dumps(cat))
    fakebin = tmp_path / "fakebin"
    fakebin.mkdir()
    (fakebin / "sudo").write_text('#!/usr/bin/env bash\nexec "$@"\n')
    (fakebin / "sudo").chmod(0o755)
    env = {"PATH": f"{fakebin}:{os.environ['PATH']}",
           "APPIMAGES_TARGET_DIR": str(tmp_path / "opt"),
           "APPIMAGES_LAUNCH_DIR": str(tmp_path / "launch"),
           "APPIMAGES_BIN_DIR": str(tmp_path / "bin"),
           "APPIMAGES_PIXMAP_DIR": str(tmp_path / "pix"),
           "APPIMAGES_THEME_ICON_DIR": str(tmp_path / "ticons"),
           "APPIMAGES_DESKTOP_DIR": str(tmp_path / "desk"),
           "APPIMAGES_SKEL_DIR": str(tmp_path / "skel"),
           "SUDO_USER": "zoth",
           "APPIMAGES_REGISTRY": str(reg)}
    for d in ("opt", "launch", "bin", "desk", "skel"):
        (tmp_path / d).mkdir()
    return reg, env


def test_full_local_install_and_remove_hermetic(tmp_path):
    reg, env = _test_registry(tmp_path)
    res = run("bash", str(reg / "scripts" / "install-appimage.sh"), "tapp", env=env)
    assert res.returncode == 0, res.stderr
    desk = (tmp_path / "launch" / "tapp.desktop").read_text()
    assert "Name=Test App" in desk and f"Exec={tmp_path}/payload.sh" in desk
    launcher = tmp_path / "bin" / "tapp"
    assert launcher.exists() and os.access(launcher, os.X_OK)
    out = run(str(launcher), "hello", env=env)
    assert "PAYLOAD-RAN hello" in out.stdout
    res = run("bash", str(BIN), "remove", "tapp",
              env={**env, "APPIMAGES_ALLOW_SUDO": "0"})
    assert res.returncode == 0
    assert not (tmp_path / "launch" / "tapp.desktop").exists()
    assert not (tmp_path / "bin" / "tapp").exists()


def test_cli_list_and_status_read_only():
    env = {"APPIMAGES_REGISTRY": str(APP)}
    res = run("bash", str(BIN), "list", env=env)
    assert res.returncode == 0, res.stderr
    rows = [ln for ln in res.stdout.splitlines() if ln and not ln.startswith(('-', 'ID'))]
    assert len(rows) == 11, res.stdout
    assert any(ln.startswith("wireshark ") for ln in rows)
    assert not any(ln.startswith("beekeeper ") for ln in rows)
    res = run("bash", str(BIN), "status", "wireshark", env=env)
    assert res.returncode == 0 and "wireshark" in res.stdout
