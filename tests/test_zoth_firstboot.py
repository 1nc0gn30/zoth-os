"""#119 zoth-firstboot: autostart provisioner guard tests (never executed)."""

from pathlib import Path
import subprocess

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-firstboot"
DESKTOP = REPO / "config" / "includes.chroot" / "etc" / "xdg" / "autostart" / "zoth-firstboot.desktop"
LIVE_SCRIPT = Path("/usr/local/bin/zoth-firstboot")
LIVE_DESKTOP = Path("/etc/xdg/autostart/zoth-firstboot.desktop")


def test_script_passes_bash_syntax_check():
    res = subprocess.run(["bash", "-n", str(SCRIPT)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


def test_marker_guard_precedes_all_mutations():
    text = SCRIPT.read_text()
    marker_line = text.index('[[ -f "$FLAG" ]]')
    for dangerous in ("chown -R", "chmod +x /usr/local/bin/zoth*",
                      "systemctl enable", "ollama serve", "ipfs init",
                      "ldconfig", "zoth-pkg verify", "notify-send"):
        assert text.index(dangerous) > marker_line, dangerous


def test_user_identity_is_parameterized():
    text = SCRIPT.read_text()
    code_lines = [ln for ln in text.splitlines() if ln.strip() and not ln.strip().startswith("#")]
    code = "\n".join(code_lines)
    assert "chown -R zoth:zoth" not in code
    assert 'su - zoth -c' not in code
    assert 'chown zoth:zoth "$FLAG"' not in code
    assert "${ZOTH_USER}" in code


def test_no_unbounded_destructive_patterns():
    text = SCRIPT.read_text()
    for bad in ("rm -rf /", "rm -rf $", "rm -rf ~", "mkfs", ":(){", "chmod -R 777"):
        assert bad not in text, bad


def test_desktop_entry_is_gated_background_job():
    unit = DESKTOP.read_text()
    assert "Type=Application" in unit
    assert "Exec=/usr/local/bin/zoth-firstboot" in unit
    assert "NoDisplay=true" in unit
    if LIVE_DESKTOP.is_file():
        assert DESKTOP.read_bytes() == LIVE_DESKTOP.read_bytes()


@pytest.mark.skipif(not LIVE_SCRIPT.is_file(), reason="no live zoth-firstboot installed on this host")
def test_live_copy_matches_repo():
    assert SCRIPT.read_bytes() == LIVE_SCRIPT.read_bytes()
