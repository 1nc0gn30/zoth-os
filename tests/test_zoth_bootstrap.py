"""#105 zoth-bootstrap: first-boot provisioner guard tests (never executed)."""

from pathlib import Path
import re
import subprocess

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-bootstrap"
AUTH_INIT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-auth-init"
UNIT = REPO / "config" / "includes.chroot" / "etc" / "systemd" / "system" / "zoth-bootstrap.service"
LIVE_SCRIPT = Path("/usr/local/bin/zoth-bootstrap")
LIVE_UNIT = Path("/etc/systemd/system/zoth-bootstrap.service")


def test_script_passes_bash_syntax_check():
    res = subprocess.run(["bash", "-n", str(SCRIPT)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


@pytest.mark.skipif(not LIVE_SCRIPT.is_file(), reason="no live zoth-bootstrap installed on this host")
def test_live_copy_matches_repo():
    assert SCRIPT.read_bytes() == LIVE_SCRIPT.read_bytes()


def test_marker_guard_exits_before_any_mutation():
    text = SCRIPT.read_text()
    marker_line = text.index('[[ -f "$MARKER" ]] && exit 0')
    for dangerous in ("apt-get", "curl --proto", "/bin/pip\" install", "ufw --force", "rustup"):
        assert text.index(dangerous) > marker_line, dangerous


def test_heredocs_are_quoted_and_tool_list_filter_present():
    text = SCRIPT.read_text()
    for delim, target in (("KALEOF", "kali.list"), ("PARROTEOF", "parrot.list"),
                          ("SUDOEOF", "99-zoth-users")):
        assert f'<< \'{delim}\'' in text, delim
    assert "Skipping suspicious tool-list entry" in text
    assert re.search(r'\^ *\[A-Za-z0-9', text), "charset gate missing"


def test_sudoers_lines_match_auth_init():
    def sudoers_lines(p):
        return sorted(ln for ln in p.read_text().splitlines()
                      if "NOPASSWD" in ln and not ln.lstrip().startswith("#"))
    assert sudoers_lines(SCRIPT) == sudoers_lines(AUTH_INIT)


def test_unit_is_oneshot_gated():
    unit = UNIT.read_text()
    assert "Type=oneshot" in unit
    assert "ConditionPathExists=!/var/lib/zothos/.bootstrap-done" in unit


@pytest.mark.skipif(not LIVE_UNIT.is_file(), reason="no live zoth-bootstrap.service installed on this host")
def test_live_bootstrap_state_is_post_run():
    res = subprocess.run(["systemctl", "is-active", "zoth-bootstrap.service"],
                         capture_output=True, text=True)
    assert res.stdout.strip() == "inactive"
    marker = Path("/var/lib/zothos/.bootstrap-done")
    # Image build pre-stamped the marker, so the unit correctly never fired
    # on this box ("Bootstrap pre-completed in ISO image").
    assert marker.is_file() and len(marker.read_text().strip()) > 0
