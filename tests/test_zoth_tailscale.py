"""#154 zoth-tailscale: mesh unit-file pins (read-only; live unit untouched)."""

import pathlib

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
UNIT = (
    REPO_ROOT / "config" / "includes.chroot" / "etc" / "systemd" / "system"
    / "zoth-tailscale.service"
)
LIVE = pathlib.Path("/etc/systemd/system/zoth-tailscale.service")


def _unit_text():
    assert UNIT.is_file(), "chroot tailscale unit missing"
    return UNIT.read_text(encoding="utf-8")


def test_unit_brings_mesh_up_without_secrets():
    text = _unit_text()
    assert "tailscale up" in text
    assert "--accept-routes" in text and "--accept-dns" in text
    assert "--authkey" not in text and "TS_AUTHKEY" not in text
    assert "head -c 8" in text  # stable hostname from machine-id, not random
    assert "ExecStop" in text and "tailscale down" in text


def test_unit_bounded_and_simple():
    text = _unit_text()
    assert "Type=simple" in text
    assert "TimeoutSec=" in text
    assert "WantedBy=multi-user.target" in text


@pytest.mark.skipif(not LIVE.is_file(), reason="no live systemd unit on this host")
def test_chroot_unit_matches_live_unit():
    assert UNIT.read_bytes() == LIVE.read_bytes()
