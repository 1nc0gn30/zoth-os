"""#161 zoth-watchdog/zoth-heal: read-only pins (timer unit untouched, no heals fired)."""

import pathlib
import re
import shutil
import subprocess

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
HEAL = (
    REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-heal"
)
CHROOT_SYSTEMD = REPO_ROOT / "config" / "includes.chroot" / "etc" / "systemd" / "system"


def _extract_fn(name):
    src = HEAL.read_text(encoding="utf-8")
    start = src.index(f"{name}() {{")
    end = src.index("}\n", src.index("printf", start) if name == "json_escape" else start) + 2
    return src[start:end]


def test_script_syntax_and_help_surface():
    subprocess.run(["bash", "-n", str(HEAL)], check=True)
    res = subprocess.run([str(HEAL), "--help"], capture_output=True, text=True, timeout=15)
    assert res.returncode == 0
    for flag in ("--all", "--quick", "--packages", "--display", "--network",
                 "--disk", "--desktop", "--audio", "--python", "--quiet", "--json"):
        assert flag in res.stdout, f"missing flag {flag}"
    assert "kwin + plasmashell" in res.stdout


def test_json_escape_vectors_isolated(tmp_path):
    helper = tmp_path / "esc.sh"
    helper.write_text(_extract_fn("json_escape") + (
        't() { got=$(json_escape "$1"); [ "$got" = "$2" ] ||'
        ' { echo "FAIL: [$1] -> [$got] want [$2]"; exit 1; }; }\n'
        't \'plain\' \'plain\'\n'
        't \'say "hi"\' \'say \\\"hi\\"\'\n'
        't \'a\\\\b\' \'a\\\\\\\\b\'\n'
        "printf 'x\\ny' | { read -r line; t \"$line\" 'x\\\\ny'; }\n"
        "echo ESCAPE-OK\n"
    ))
    res = subprocess.run(["bash", str(helper)], capture_output=True, text=True, timeout=15)
    assert res.returncode == 0, res.stdout + res.stderr
    assert "ESCAPE-OK" in res.stdout


def test_record_action_escapes_and_audio_targets_console_user():
    src = HEAL.read_text(encoding="utf-8")
    assert "json_escape \"$details\"" in src or 'json_escape "$details"' in src
    assert "sudo -n -u" in src and "XDG_RUNTIME_DIR" in src
    assert "systemctl --user restart pipewire" in src


def test_shellcheck_no_errors():
    if shutil.which("shellcheck") is None:
        pytest.skip("shellcheck not installed")
    res = subprocess.run(["shellcheck", "-S", "error", str(HEAL)],
                         capture_output=True, text=True, timeout=60)
    assert res.returncode == 0, res.stdout


@pytest.mark.parametrize("unit", ["zoth-watchdog.timer", "zoth-watchdog.service"])
def test_chroot_unit_matches_live(unit):
    live = pathlib.Path("/etc/systemd/system") / unit
    if not live.is_file():
        pytest.skip("no live unit on this host")
    assert (CHROOT_SYSTEMD / unit).read_bytes() == live.read_bytes()
