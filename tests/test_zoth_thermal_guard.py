"""#157 zoth-thermal-guard: fail-safe parsing + per-sensor ceilings (unit untouched)."""

import subprocess
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
GUARD = (
    REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin"
    / "zoth-thermal-guard"
)

SAMPLE_SENSORS = """coretemp-isa-0000
Package id 0:  +70.0°C  (high = +100.0°C, crit = +100.0°C)
Core 0:        +69.0°C

pch_cannonlake-virtual-0
Adapter: Virtual device
temp1:        +67.0°C
"""


def _load():
    loader = SourceFileLoader("zoth_thermal_guard_repo", str(GUARD))
    spec = spec_from_loader(loader.name, loader)
    mod = module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def test_parses_package_and_pch(monkeypatch):
    mod = _load()
    monkeypatch.setattr(mod.subprocess, "check_output",
                        lambda *a, **k: SAMPLE_SENSORS)
    pkg, pch = mod.get_temps()
    assert pkg == 70.0 and pch == 67.0


def test_blind_sensors_hold_nothing(monkeypatch):
    mod = _load()

    def boom(*a, **k):
        raise FileNotFoundError("no sensors binary")

    monkeypatch.setattr(mod.subprocess, "check_output", boom)
    pkg, pch = mod.get_temps()
    assert (pkg, pch) == (None, None), "must never fake a cool 50.0 default"


def test_partial_parse_keeps_what_it_knows(monkeypatch):
    mod = _load()
    monkeypatch.setattr(mod.subprocess, "check_output",
                        lambda *a, **k: "Package id 0:  +61.5°C\n")
    assert mod.get_temps() == (61.5, None)


def test_per_sensor_ceilings_and_no_bare_excepts():
    src = GUARD.read_text(encoding="utf-8")
    assert "except:" not in src
    assert "TEMP_CEILING_PCH" in src
    loop = src.split("while True:")[1]
    assert "TEMP_CEILING_PCH" in loop, "PCH ceiling must gate the loop"
    assert "is None" in loop, "blind cycles must hold, not restore"
    assert "timeout=" in src


def test_live_governor_state_sane():
    max_perf = Path("/sys/devices/system/cpu/intel_pstate/max_perf_pct")
    no_turbo = Path("/sys/devices/system/cpu/intel_pstate/no_turbo")
    if not (max_perf.is_file() and no_turbo.is_file()):
        return  # not an intel_pstate host
    perf = int(max_perf.read_text().strip())
    assert 30 <= perf <= 100, f"clamp out of sane range: {perf}"
    assert no_turbo.read_text().strip() in ("0", "1")
