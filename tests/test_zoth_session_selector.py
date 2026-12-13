"""#148 zoth-session-selector: sandboxed routing matrix (live boot file untouched)."""

import shutil
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
SELECTOR = (
    REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin"
    / "zoth-session-selector"
)
LIVE = Path("/usr/local/bin/zoth-session-selector")

BASE_CONF = "[General]\nDisplayServer=x11\n\n[Autologin]\nUser=zoth\nSession=plasmax11.desktop\nRelogin=false\n"


def _run(conf_text, cmdline_text):
    d = Path(subprocess.run(
        ["mktemp", "-d"], capture_output=True, text=True, check=True,
    ).stdout.strip())
    try:
        conf = d / "autologin.conf"
        cmd = d / "cmdline"
        if conf_text is not None:
            conf.write_text(conf_text)
        cmd.write_text(cmdline_text)
        env = {"ZOTH_SDDM_CONF": str(conf), "ZOTH_CMDLINE": str(cmd),
               "PATH": "/usr/bin:/bin"}
        res = subprocess.run(
            ["bash", str(SELECTOR)], capture_output=True, text=True,
            env=env, timeout=15,
        )
        assert res.returncode == 0, res.stderr
        return conf.read_text() if conf.is_file() else None
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_script_syntax_and_executable_bit():
    res = subprocess.run(["bash", "-n", str(SELECTOR)],
                         capture_output=True, text=True)
    assert res.returncode == 0, res.stderr
    assert SELECTOR.stat().st_mode & 0o111


@pytest.mark.skipif(not LIVE.is_file(), reason="no live zoth-session-selector installed on this host")
def test_live_file_preserved_and_documented():
    assert LIVE.is_file()  # standing boot path, intentionally untouched
    live = LIVE.read_text(encoding="utf-8")
    assert 'grep -qw "zoth_session=lite" /proc/cmdline' in live


def test_lite_param_selects_lite_session():
    out = _run(BASE_CONF, "BOOT_IMAGE=/vmlinuz zoth_session=lite quiet")
    assert "\nSession=zothos-lite.desktop\n" in out


def test_absent_param_selects_full_session():
    out = _run(BASE_CONF.replace("plasmax11", "zothos-lite"),
               "BOOT_IMAGE=/vmlinuz quiet splash")
    assert "\nSession=plasmax11.desktop\n" in out


def test_lookalike_param_does_not_match():
    out = _run(BASE_CONF, "zoth_session=litex zoth_session_lite")
    assert "\nSession=plasmax11.desktop\n" in out


def test_missing_session_key_gets_appended_not_ignored():
    conf = "[Autologin]\nUser=zoth\n"
    out = _run(conf, "zoth_session=lite")
    assert "Session=zothos-lite.desktop" in out


def test_missing_conf_exits_zero_without_action():
    d = Path(subprocess.run(
        ["mktemp", "-d"], capture_output=True, text=True, check=True,
    ).stdout.strip())
    try:
        cmd = d / "cmdline"
        cmd.write_text("zoth_session=lite")
        res = subprocess.run(
            ["bash", str(SELECTOR)], capture_output=True, text=True,
            env={"ZOTH_SDDM_CONF": str(d / "nope.conf"),
                 "ZOTH_CMDLINE": str(cmd), "PATH": "/usr/bin:/bin"},
            timeout=15,
        )
        assert res.returncode == 0
        assert not (d / "nope.conf").exists()
    finally:
        shutil.rmtree(d, ignore_errors=True)
