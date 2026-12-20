"""Hermetic desktop realities: catalog, prompt matcher, wallpaper, and cue files."""

from pathlib import Path
import json
import os
import subprocess
import sys
import wave

import pytest

REPO = Path(__file__).resolve().parent.parent
CHROOT = REPO / "config" / "includes.chroot"
LIB = CHROOT / "usr" / "local" / "lib"
sys.path.insert(0, str(LIB))

from zothos.hermetic_realities import (  # noqa: E402
    REALITIES,
    catalog_document,
    match_prompt,
    normalize_mode,
    resolve_prompt,
)

QML = CHROOT / "usr/share/plasma/wallpapers/org.zothos.interactive/contents/ui/main.qml"
MODE = CHROOT / "usr/local/bin/zoth-mode"
DAEMON = CHROOT / "usr/local/bin/zoth-cursor-daemon"
CATALOG = CHROOT / "usr/share/zothos/realities/hermetic-realities.json"
SCHEMES = CHROOT / "usr/share/color-schemes"
SOUNDS = CHROOT / "usr/share/sounds/zothos"
EXPECTED = ("orrery", "eclipse", "vault", "marble", "comet", "temple", "abyss", "zodiac")


def test_catalog_has_eight_distinct_realities():
    ids = [item["id"] for item in REALITIES]
    assert ids == list(EXPECTED)
    scenes = {item["scene"] for item in REALITIES}
    assert scenes == set(EXPECTED)
    kinds = {item["cursorKind"] for item in REALITIES}
    assert {"ring", "eclipse", "cross", "column", "comet", "diamond"} <= kinds
    fonts = {item["fontUi"] for item in REALITIES}
    assert len(fonts) >= 3
    on_disk = json.loads(CATALOG.read_text(encoding="utf-8"))
    assert [row["id"] for row in on_disk["realities"]] == list(EXPECTED)
    assert on_disk["schema"] == catalog_document()["schema"]


@pytest.mark.parametrize(
    ("sentence", "reality"),
    [
        ("a cold lunar temple of silver and lapis", "temple"),
        ("brass orrery of planets", "orrery"),
        ("black sun corona", "eclipse"),
        ("indigo star chart in the vault", "vault"),
        ("parian marble colonnade", "marble"),
        ("ice comet procession", "comet"),
        ("verdigris abyss nave", "abyss"),
        ("copper zodiac armillary", "zodiac"),
        ("switch to the phosphor matrix", "matrix"),
    ],
)
def test_prompt_keywords_pick_one_reality(sentence, reality):
    hit = match_prompt(sentence)
    assert hit is not None
    assert hit["id"] == reality
    assert hit["via"] == "keywords"
    assert resolve_prompt(sentence, allow_ollama=False)["id"] == reality


def test_tied_prompt_does_not_guess():
    assert match_prompt("moon marble") is None
    assert resolve_prompt("moon marble", allow_ollama=False) is None


def test_normalize_keeps_hermetic_ids():
    assert normalize_mode("lunar") == "temple"
    assert normalize_mode("black-sun") == "eclipse"
    assert normalize_mode("not-a-reality") == "gold"
    assert normalize_mode("orrery") == "orrery"


def test_wallpaper_and_switcher_name_every_reality():
    qml = QML.read_text(encoding="utf-8")
    mode = MODE.read_text(encoding="utf-8")
    daemon = DAEMON.read_text(encoding="utf-8")
    assert "function paintHermeticScene" in qml
    assert "do_POST" in daemon
    assert "/reality" in daemon
    for item in REALITIES:
        assert f'"{item["id"]}"' in qml
        assert f'primary: [{", ".join(str(c) for c in item["palette"]["nebulaA"])}]' in qml
        assert item["id"] in mode
        scheme = SCHEMES / f"{item['scheme']}.colors"
        text = scheme.read_text(encoding="utf-8")
        assert f"ColorScheme={item['scheme']}" in text
        cue = SOUNDS / item["sound"]
        with wave.open(str(cue)) as handle:
            assert handle.getnchannels() == 1
            assert handle.getframerate() == 22050
            assert handle.getnframes() > 1000


def test_mode_script_applies_a_reality_without_touching_the_live_desktop(tmp_path):
    empty = tmp_path / "bin"
    empty.mkdir()
    for name in ("qdbus6", "kwriteconfig6", "aplay", "paplay", "pw-play", "notify-send", "systemctl"):
        stub = empty / name
        stub.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
        stub.chmod(0o755)
    env = os.environ.copy()
    env["PATH"] = f"{empty}:/usr/bin:/bin"
    env["HOME"] = str(tmp_path / "home")
    (tmp_path / "home").mkdir()
    proc = subprocess.run(
        ["/bin/bash", "-n", str(MODE)],
        check=False,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr
    proc = subprocess.run(
        ["/bin/bash", str(MODE), "temple"],
        check=False,
        capture_output=True,
        text=True,
        env=env,
    )
    assert proc.returncode == 0, proc.stderr + proc.stdout
    assert "Lunar Temple" in proc.stdout
    state = (tmp_path / "home" / ".config" / "zothos" / "current_mode").read_text(encoding="utf-8")
    assert state.strip() == "temple"
    character = json.loads((tmp_path / "home" / ".config" / "zothos" / "active_character.json").read_text(encoding="utf-8"))
    assert character["mode"] == "temple"
    assert character["color"] == "#E7EEF6"
