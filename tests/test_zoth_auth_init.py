"""#103 zoth-auth-init: oneshot boot service guard tests (service never touched)."""

from pathlib import Path
import re
import stat
import subprocess

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-auth-init"
UNIT = REPO / "config" / "includes.chroot" / "etc" / "systemd" / "system" / "zoth-auth-init.service"
LIVE_SCRIPT = Path("/usr/local/bin/zoth-auth-init")
LIVE_UNIT = Path("/etc/systemd/system/zoth-auth-init.service")


def test_script_passes_bash_syntax_check():
    res = subprocess.run(["bash", "-n", str(SCRIPT)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


@pytest.mark.skipif(
    not (LIVE_SCRIPT.is_file() and LIVE_UNIT.is_file()),
    reason="no live zoth-auth-init installed on this host",
)
def test_live_copies_match_repo():
    assert SCRIPT.read_bytes() == LIVE_SCRIPT.read_bytes()
    assert UNIT.read_bytes() == LIVE_UNIT.read_bytes()


def test_no_recursive_chown_of_established_homes():
    lines = SCRIPT.read_text().splitlines()
    # Exactly one chown -R in real code (comments excluded), and it lives in
    # the fresh-home (skel-populate) branch where only skel content exists.
    code = "\n".join(ln for ln in lines if not ln.lstrip().startswith("#"))
    # Exactly two in real code: the root-owned sudoers dir, and the fresh-home
    # (skel-populate) branch where only skel content exists — never a blind -R
    # over an established home.
    assert code.count("chown -R") == 2
    assert 'chown -R root:root /etc/sudoers' in code
    fresh_branch = code[code.index("if [ ! -f \"/home/$u/.profile\" ]"):code.index("else")]
    assert 'chown -R "$u:$u"' in fresh_branch


def test_heredocs_are_quoted_and_purge_globs_are_narrow():
    text = SCRIPT.read_text()
    for delim in ("SUDOEOF", "ACCEO", "ACCEO2"):
        assert f'<< "{delim}"' in text, f"unquoted heredoc: {delim}"
    assert "/home/*/Desktop/*debian*" not in text
    assert re.search(r"calamares\*\.desktop", text)


def test_service_unit_constraints():
    unit = UNIT.read_text()
    assert "Type=oneshot" in unit
    assert "TimeoutSec=15" in unit
    assert "RemainAfterExit=yes" in unit


@pytest.mark.skipif(
    not LIVE_UNIT.is_file(),
    reason="no live zoth-auth-init.service installed on this host",
)
def test_live_service_exited_successfully():
    res = subprocess.run(
        ["systemctl", "show", "zoth-auth-init.service",
         "-p", "Result,ExecMainStatus,ActiveState"],
        capture_output=True, text=True)
    assert res.returncode == 0
    props = dict(ln.split("=", 1) for ln in res.stdout.splitlines() if "=" in ln)
    assert props.get("Result") == "success"
    assert props.get("ExecMainStatus") == "0"
    assert props.get("ActiveState") == "active"
