"""#121 zoth-ghost service: daemon + unit guard tests (never executed)."""

from pathlib import Path
import subprocess

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-ghost"
UNIT = REPO / "config" / "includes.chroot" / "etc" / "systemd" / "system" / "zoth-ghost.service"
LIVE_SCRIPT = Path("/usr/local/bin/zoth-ghost")
LIVE_UNIT = Path("/etc/systemd/system/zoth-ghost.service")


def test_script_passes_bash_syntax_check():
    res = subprocess.run(["bash", "-n", str(SCRIPT)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


def test_action_dispatch_is_case_only():
    """No user input may reach an execution primitive: the action word is
    matched by `case`, everything executed is a fixed string."""
    text = SCRIPT.read_text()
    for bad in ("eval ", "exec $", "$($action", "`$action", "| sh", "curl |", "wget |"):
        assert bad not in text, f"dynamic execution pattern: {bad}"
    assert 'action="${1:-interactive}"' in text
    assert 'case "$action" in' in text


def test_variables_are_quoted_in_destructive_paths():
    text = SCRIPT.read_text()
    for fixed in ('"$iface"', '"$ghost_host"', '"$hf"', '"$GHOST_STATE"'):
        assert fixed in text, f"unquoted variable: {fixed}"
    assert "rm -rf / " not in text and "rm -rf /*" not in text


def test_unit_is_hardened_and_wired():
    unit = UNIT.read_text()
    assert "Type=simple" in unit
    assert "ExecStart=/usr/local/bin/zoth-ghost start" in unit
    assert "ExecStop=/usr/local/bin/zoth-ghost stop" in unit
    assert "ExecReload=/usr/local/bin/zoth-ghost scrub" in unit
    for directive in ("NoNewPrivs=yes", "ProtectSystem=full",
                      "ProtectHome=yes", "PrivateTmp=yes"):
        assert directive in unit, f"missing hardening: {directive}"
    assert "WantedBy=multi-user.target" in unit


@pytest.mark.skipif(
    not (LIVE_SCRIPT.is_file() and LIVE_UNIT.is_file()),
    reason="no live zoth-ghost installed on this host",
)
def test_live_copies_match_repo():
    assert SCRIPT.read_bytes() == LIVE_SCRIPT.read_bytes()
    assert UNIT.read_bytes() == LIVE_UNIT.read_bytes()


def test_service_stays_inactive():
    res = subprocess.run(["systemctl", "is-active", "zoth-ghost.service"],
                         capture_output=True, text=True)
    assert res.stdout.strip() == "inactive"
