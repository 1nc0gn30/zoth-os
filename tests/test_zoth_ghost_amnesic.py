"""#122 zoth-ghost-amnesic: shutdown scrubber + amnesic shell (never executed)."""

from pathlib import Path
import subprocess

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-ghost-amnesic"
UNIT = REPO / "config" / "includes.chroot" / "etc" / "systemd" / "system" / "zoth-ghost-amnesic.service"
DESKTOP = REPO / "config" / "includes.chroot" / "usr" / "share" / "applications" / "zoth-ghost-amnesic.desktop"
LIVE_SCRIPT = Path("/usr/local/bin/zoth-ghost-amnesic")
LIVE_UNIT = Path("/etc/systemd/system/zoth-ghost-amnesic.service")


def test_script_passes_bash_syntax_check():
    res = subprocess.run(["bash", "-n", str(SCRIPT)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


def test_no_dynamic_command_construction():
    text = SCRIPT.read_text()
    for bad in ("$(", "`", "eval ", "exec $", "| sh", "curl |", "wget |"):
        assert bad not in text, f"dynamic execution pattern: {bad}"
    # tor provisioning is a fixed package list with a fail-soft fallback
    assert "apt-get install -y tor torsocks" in text


def test_interactive_entry_needs_terminal():
    # The script exec's an interactive torsocks/amnesic bash; without a
    # terminal the desktop launcher would open and instantly vanish.
    assert "Terminal=true" in DESKTOP.read_text()


def test_scrub_unit_is_gated_and_quoted():
    unit = UNIT.read_text()
    assert "Type=oneshot" in unit
    assert "Before=" in unit and "shutdown.target" in unit
    assert 'ExecStart=/bin/bash -c "if [ -x /usr/local/bin/zoth-ghost ]; then' in unit
    # every destructive path is quoted and best-effort
    assert "shred -u -z -n 3" in unit and "$h" in unit
    assert unit.count("|| true") >= 3
    assert "rm -rf / " not in unit and "rm -rf /*" not in unit


@pytest.mark.skipif(
    not (LIVE_SCRIPT.is_file() and LIVE_UNIT.is_file()),
    reason="no live zoth-ghost-amnesic installed on this host",
)
def test_live_copies_match_repo():
    assert SCRIPT.read_bytes() == LIVE_SCRIPT.read_bytes()
    assert UNIT.read_bytes() == LIVE_UNIT.read_bytes()
    live_desktop = Path("/usr/share/applications/zoth-ghost-amnesic.desktop")
    if live_desktop.is_file():
        assert DESKTOP.read_bytes() == live_desktop.read_bytes()


def test_service_stays_inactive_until_shutdown():
    res = subprocess.run(["systemctl", "is-active", "zoth-ghost-amnesic.service"],
                         capture_output=True, text=True)
    assert res.stdout.strip() == "inactive"
