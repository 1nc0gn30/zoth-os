"""Deterministic tests for zoth-sandbox CLI, zothnet-tor-mode helper, and ZOTH_ISO_OUT wiring."""

from __future__ import annotations

import json
import os
import stat
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
CHROOT_BIN = REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin"
ZOTH_SANDBOX = CHROOT_BIN / "zoth-sandbox"
BIN_ZOTH_SANDBOX = REPO_ROOT / "bin" / "zoth-sandbox"
ZOTHNET_TOR_MODE = CHROOT_BIN / "zothnet-tor-mode"
BUILD_ISO = REPO_ROOT / "build" / "build-iso.sh"
PACK_ISO = REPO_ROOT / "build" / "pack-iso.sh"
SPLIT_ISO = REPO_ROOT / "build" / "split-iso.sh"
SANDBOX_DOC = REPO_ROOT / "docs" / "DUALBOOT_SANDBOX.md"


def _run(cmd: list[str], env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, env=env, check=False)


def test_sandbox_and_tor_mode_scripts_exist_and_executable():
    for path in (ZOTH_SANDBOX, BIN_ZOTH_SANDBOX, ZOTHNET_TOR_MODE):
        assert path.is_file(), f"missing {path}"
        assert os.access(path, os.X_OK), f"not executable: {path}"
    assert ZOTH_SANDBOX.read_bytes() == BIN_ZOTH_SANDBOX.read_bytes(), (
        "bin/zoth-sandbox must stay in sync with chroot usr/local/bin/zoth-sandbox"
    )


def test_zoth_sandbox_help_and_env():
    res_help = _run([str(ZOTH_SANDBOX), "--help"])
    assert res_help.returncode == 0
    for sub in ("status", "env", "exec", "audit-chroot", "diff-primary"):
        assert sub in res_help.stdout

    res_env = _run([str(ZOTH_SANDBOX), "env", "--no-mkdir"])
    assert res_env.returncode == 0
    for key in (
        "GOCACHE",
        "GOMODCACHE",
        "NPM_CONFIG_CACHE",
        "PIP_CACHE_DIR",
        "VITE_CACHE_DIR",
        "TMPDIR",
        "ZOTH_DEV_ROOT",
        "ZOTH_ISO_OUT",
    ):
        assert f"export {key}=" in res_env.stdout

    res_env_json = _run([str(ZOTH_SANDBOX), "env", "--no-mkdir", "--json"])
    assert res_env_json.returncode == 0
    data = json.loads(res_env_json.stdout)
    assert data["env"]["ZOTH_DEV_ROOT"] == "/mnt/zoth-dev"
    assert data["env"]["ZOTH_ISO_OUT"] == "/mnt/zoth-dev/iso-builds"
    assert data["env"]["TMPDIR"].startswith("/mnt/zoth-dev/.sandbox/")


def test_zoth_sandbox_status_json():
    res = _run([str(ZOTH_SANDBOX), "status", "--json"])
    data = json.loads(res.stdout)
    assert data["tool"] == "zoth-sandbox"
    assert "primary_root" in data and "sandbox_mount" in data
    assert data["primary_root"]["free_gb"] >= 0
    repo_names = [r["name"] for r in data["repos"]]
    for expected in ("zothnet", "zothos-lite", "zoth-os", "zoth-studio-v2", "zoth-civilization"):
        assert expected in repo_names
    ports = [p["port"] for p in data["ports"]]
    assert ports == list(range(19081, 19090))

    if os.path.ismount("/mnt/zoth-dev"):
        assert res.returncode == 0
        assert data["isolated"] is True
        assert data["distinct_filesystem"] is True
        assert data["sandbox_mount"]["free_gb"] > 0


def test_zoth_sandbox_exec_isolates_env():
    res = _run(
        [
            str(ZOTH_SANDBOX),
            "exec",
            "--",
            "python3",
            "-c",
            (
                "import json, os; print(json.dumps({"
                "'TMPDIR': os.environ.get('TMPDIR'), "
                "'GOCACHE': os.environ.get('GOCACHE'), "
                "'ZOTH_ISO_OUT': os.environ.get('ZOTH_ISO_OUT'), "
                "'ZOTH_DEV_ROOT': os.environ.get('ZOTH_DEV_ROOT')"
                "}))"
            ),
        ]
    )
    assert res.returncode == 0, res.stderr
    out = json.loads(res.stdout)
    assert out["ZOTH_DEV_ROOT"] == "/mnt/zoth-dev"
    assert out["ZOTH_ISO_OUT"] == "/mnt/zoth-dev/iso-builds"
    assert out["TMPDIR"] == "/mnt/zoth-dev/.sandbox/tmp"
    assert out["GOCACHE"] == "/mnt/zoth-dev/.sandbox/cache/go-build"


def test_zoth_sandbox_audit_chroot_passes_and_catches_regressions(tmp_path: Path):
    # 1. Live repo chroot bin audit must pass with zero issues
    res = _run([str(ZOTH_SANDBOX), "audit-chroot", "--chroot-bin", str(CHROOT_BIN), "--json"])
    assert res.returncode == 0, res.stdout + res.stderr
    report = json.loads(res.stdout)
    assert report["passed"] is True
    assert report["counts"]["regular_files"] >= 350
    assert report["issues"]["missing_exec_bit"] == []
    assert report["issues"]["invalid_shebang"] == []
    assert report["issues"]["syntax_errors"] == []

    # 2. Synthetic regression fixture: missing +x and broken bash syntax must fail
    fake_bin = tmp_path / "bin"
    fake_bin.mkdir()
    no_exec = fake_bin / "zoth-no-exec"
    no_exec.write_text("#!/usr/bin/env bash\necho ok\n", encoding="utf-8")
    no_exec.chmod(0o644)

    bad_bash = fake_bin / "zoth-bad-bash"
    bad_bash.write_text("#!/usr/bin/env bash\nif [ 1 = 1 ]; then\n", encoding="utf-8")
    bad_bash.chmod(stat.S_IRWXU)

    bad_res = _run([str(ZOTH_SANDBOX), "audit-chroot", "--chroot-bin", str(fake_bin), "--json"])
    assert bad_res.returncode == 1
    bad_report = json.loads(bad_res.stdout)
    assert bad_report["passed"] is False
    assert "zoth-no-exec" in bad_report["issues"]["missing_exec_bit"]
    assert any(item["name"] == "zoth-bad-bash" for item in bad_report["issues"]["syntax_errors"])


def test_zoth_sandbox_diff_primary_json():
    res = _run([str(ZOTH_SANDBOX), "diff-primary", "--json"])
    assert res.returncode == 0
    data = json.loads(res.stdout)
    assert data["read_only"] is True
    assert len(data["repos"]) == 5


def test_zothnet_tor_mode_json_and_dry_run():
    res_help = _run([str(ZOTHNET_TOR_MODE), "--help"])
    assert res_help.returncode == 0
    assert "Sphinx" in res_help.stdout

    res = _run([str(ZOTHNET_TOR_MODE), "--json"])
    assert res.returncode == 0, res.stdout + res.stderr
    data = json.loads(res.stdout)
    assert data["tool"] == "zothnet-tor-mode"
    assert data["ready"] is True
    assert data["binary"]["available"] is True
    assert data["privacy"]["hops"] == 3
    assert data["privacy"]["packet_framing_bytes"] == 1280
    assert data["privacy"]["chaff_cover_traffic"]["enabled"] is True
    assert data["privacy"]["socks5_proxy"]["uri"] == "socks5h://127.0.0.1:9055"
    assert all(data["invariants"].values())

    # 5-hop paranoid sandbox dry-run
    res_dry = _run(
        [str(ZOTHNET_TOR_MODE), "start", "--hops", "5", "--sandbox", "--dry-run", "--json"]
    )
    assert res_dry.returncode == 0, res_dry.stdout + res_dry.stderr
    dry = json.loads(res_dry.stdout)
    assert dry["dry_run"] is True
    assert dry["env"]["ZOTHNET_ONION_HOPS"] == "5"
    assert dry["env"]["ZOTHNET_SOCKS5_ADDR"] == "127.0.0.1:19085"
    assert dry["env"]["ALL_PROXY"] == "socks5h://127.0.0.1:19085"
    assert "127.0.0.1:19082" in dry["command"]


def test_iso_build_scripts_support_zoth_iso_out_and_docs_exist():
    for script in (BUILD_ISO, PACK_ISO, SPLIT_ISO):
        src = script.read_text(encoding="utf-8")
        assert "ZOTH_ISO_OUT" in src, f"{script.name} must support ZOTH_ISO_OUT"
        assert "/mnt/zoth-dev/iso-builds" in src, f"{script.name} must auto-detect /mnt/zoth-dev/iso-builds"
        syn = _run(["bash", "-n", str(script)])
        assert syn.returncode == 0, syn.stderr

    assert SANDBOX_DOC.is_file()
    readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert "docs/DUALBOOT_SANDBOX.md" in readme
