#!/usr/bin/env python3
"""Eight hermetic space realities for the ZothOS desktop.

The catalog is the source for the interactive wallpaper palettes, the Plasma
color schemes, the cue tones, and the local prompt matcher. Ollama is asked
only on 127.0.0.1 when a sentence does not already pick a single reality.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import struct
import subprocess
import sys
import urllib.request
import wave
from pathlib import Path

SCHEMA = "zothos/hermetic-reality/v1"

# keyword, reality id. Longer phrases are listed first and score higher.
KEYWORDS = (
    ("black sun", "eclipse"),
    ("degree ring", "orrery"),
    ("star chart", "vault"),
    ("silver column", "temple"),
    ("classical court", "marble"),
    ("violet dust", "comet"),
    ("deep choir", "abyss"),
    ("clockwork", "orrery"),
    ("astrarium", "orrery"),
    ("orrery", "orrery"),
    ("copernicus", "orrery"),
    ("brass", "orrery"),
    ("planet", "orrery"),
    ("eclipse", "eclipse"),
    ("corona", "eclipse"),
    ("occultation", "eclipse"),
    ("vault", "vault"),
    ("indigo", "vault"),
    ("platinum", "vault"),
    ("observatory", "vault"),
    ("parian", "marble"),
    ("marble", "marble"),
    ("colonnade", "marble"),
    ("atrium", "marble"),
    ("bronze", "marble"),
    ("procession", "comet"),
    ("meteor", "comet"),
    ("comet", "comet"),
    ("ice tail", "comet"),
    ("selene", "temple"),
    ("lunar", "temple"),
    ("lapis", "temple"),
    ("moon", "temple"),
    ("temple", "temple"),
    ("verdigris", "abyss"),
    ("subterranean", "abyss"),
    ("drowned", "abyss"),
    ("abyss", "abyss"),
    ("nave", "abyss"),
    ("armillary", "zodiac"),
    ("constellation", "zodiac"),
    ("ecliptic", "zodiac"),
    ("zodiac", "zodiac"),
    ("copper", "zodiac"),
    ("azoth", "gold"),
    ("sanctum", "gold"),
    ("gold", "gold"),
    ("ghost", "ghost"),
    ("crimson", "ghost"),
    ("stealth", "ghost"),
    ("matrix", "matrix"),
    ("phosphor", "matrix"),
    ("netrunner", "matrix"),
    ("windows", "incognito"),
    ("fluent", "incognito"),
    ("incognito", "incognito"),
)

REALITIES = (
    {
        "id": "orrery",
        "name": "Astrarium Orrery",
        "scene": "orrery",
        "cursorKind": "armillary",
        "glyph": "☉",
        "blurb": "Brass planets turn on a stone night, with a degree ring that follows the cursor.",
        "label": "ASTRARIUM ORRERY  ·  BRASS PLANETS  ·  DEGREE RING",
        "charTag": "1NC0GN30 // ARMILLARY RIG",
        "fontUi": "Cinzel",
        "fontMono": "JetBrains Mono",
        "cursorTheme": "Zoth-Azoth-Gold",
        "gtkTheme": "Zoth-Azoth-Gold",
        "scheme": "ZothOrrery",
        "schemeName": "Zoth Astrarium Orrery",
        "konsole": "Zoth-Orrery",
        "sound": "orrery.wav",
        "freqs": [196.0, 294.0, 392.0],
        "wave": "sine",
        "cueSeconds": 1.6,
        "motif": [(0.00, 0.08, 196.0), (0.40, 0.08, 196.0), (0.80, 0.08, 247.0), (1.20, 0.22, 392.0)],
        "palette": {
            "bg": "#100C07",
            "surface": "#24180E",
            "primary": "#D4B06A",
            "secondary": "#8C6830",
            "text": "#F3E6C8",
            "accent": "#E8D0A0",
            "specular": "#FFF4DC",
            "bgTop": [8, 6, 3],
            "bgMid": [28, 18, 8],
            "bgBot": [6, 4, 2],
            "nebulaA": [212, 176, 106],
            "nebulaB": [232, 208, 160],
            "charHigh": [255, 236, 200],
            "charMid": [196, 150, 72],
            "charLow": [72, 48, 18],
            "charRim": [255, 220, 160],
            "shadow": [32, 22, 10],
        },
    },
    {
        "id": "eclipse",
        "name": "Black Sun Eclipse",
        "scene": "eclipse",
        "cursorKind": "eclipse",
        "glyph": "☾",
        "blurb": "A dark disk and a silver corona. The cursor is a broken ring of daylight.",
        "label": "BLACK SUN ECLIPSE  ·  SILVER CORONA  ·  OCCULTED DISK",
        "charTag": "1NC0GN30 // CORONA RIG",
        "fontUi": "Orbitron",
        "fontMono": "JetBrains Mono",
        "cursorTheme": "Zoth-Hermetic",
        "gtkTheme": "Zoth-Hermetic",
        "scheme": "ZothEclipse",
        "schemeName": "Zoth Black Sun Eclipse",
        "konsole": "Zoth-Eclipse",
        "sound": "eclipse.wav",
        "freqs": [55.0, 110.0, 1760.0],
        "wave": "sine",
        "cueSeconds": 1.8,
        "motif": [(0.00, 0.95, 55.0), (0.55, 0.70, 110.0), (1.15, 0.18, 1760.0)],
        "palette": {
            "bg": "#07080C",
            "surface": "#12141C",
            "primary": "#C9D2DC",
            "secondary": "#6E7A88",
            "text": "#F4F7FB",
            "accent": "#9BB4FF",
            "specular": "#FFFFFF",
            "bgTop": [4, 5, 10],
            "bgMid": [12, 14, 22],
            "bgBot": [3, 3, 6],
            "nebulaA": [201, 210, 220],
            "nebulaB": [120, 150, 255],
            "charHigh": [255, 255, 255],
            "charMid": [180, 196, 214],
            "charLow": [28, 34, 48],
            "charRim": [155, 180, 255],
            "shadow": [8, 10, 18],
        },
    },
    {
        "id": "vault",
        "name": "Stellar Vault",
        "scene": "vault",
        "cursorKind": "sextant",
        "glyph": "✦",
        "blurb": "An indigo chart room. Platinum ticks, and a cursor that is a surveyor's cross.",
        "label": "STELLAR VAULT  ·  INDIGO CHART  ·  PLATINUM TICKS",
        "charTag": "1NC0GN30 // CHART RIG",
        "fontUi": "Orbitron",
        "fontMono": "JetBrains Mono",
        "cursorTheme": "Zoth-Hermetic-Matrix",
        "gtkTheme": "Zoth-Hermetic-Matrix",
        "scheme": "ZothVault",
        "schemeName": "Zoth Stellar Vault",
        "konsole": "Zoth-Vault",
        "sound": "vault.wav",
        "freqs": [174.0, 261.0, 349.0],
        "wave": "triangle",
        "cueSeconds": 1.2,
        "motif": [(0.00, 0.05, 523.0), (0.14, 0.05, 659.0), (0.28, 0.05, 784.0), (0.42, 0.05, 1046.0), (0.64, 0.22, 1568.0)],
        "palette": {
            "bg": "#070814",
            "surface": "#12142A",
            "primary": "#8EA2FF",
            "secondary": "#4C5CB5",
            "text": "#E4E7F5",
            "accent": "#D6DBFF",
            "specular": "#F7F8FF",
            "bgTop": [5, 6, 16],
            "bgMid": [14, 16, 40],
            "bgBot": [4, 4, 12],
            "nebulaA": [142, 162, 255],
            "nebulaB": [214, 219, 255],
            "charHigh": [236, 240, 255],
            "charMid": [126, 146, 240],
            "charLow": [24, 28, 64],
            "charRim": [200, 210, 255],
            "shadow": [10, 12, 28],
        },
    },
    {
        "id": "marble",
        "name": "Parian Court",
        "scene": "marble",
        "cursorKind": "flute",
        "glyph": "❖",
        "blurb": "A night court of warm stone. Fluted columns, oxidized bronze, and a quiet tap.",
        "label": "PARIAN COURT  ·  WARM STONE  ·  FLUTED COLUMNS",
        "charTag": "1NC0GN30 // COURT RIG",
        "fontUi": "Cormorant Garamond",
        "fontMono": "Liberation Mono",
        "cursorTheme": "Zoth-Azoth-Gold",
        "gtkTheme": "Zoth-Azoth-Gold",
        "scheme": "ZothMarble",
        "schemeName": "Zoth Parian Court",
        "konsole": "Zoth-Marble",
        "sound": "marble.wav",
        "freqs": [220.0, 330.0, 440.0],
        "wave": "sine",
        "cueSeconds": 2.0,
        "motif": [(0.04, 1.5, 220.0), (0.18, 1.35, 330.0)],
        "palette": {
            "bg": "#1A1612",
            "surface": "#2A241C",
            "primary": "#E7D7C3",
            "secondary": "#B08D57",
            "text": "#F4EFE6",
            "accent": "#C4A574",
            "specular": "#FFF8EF",
            "bgTop": [22, 18, 14],
            "bgMid": [42, 34, 26],
            "bgBot": [14, 11, 8],
            "nebulaA": [231, 215, 195],
            "nebulaB": [176, 141, 87],
            "charHigh": [255, 246, 234],
            "charMid": [214, 186, 150],
            "charLow": [62, 48, 32],
            "charRim": [196, 165, 116],
            "shadow": [28, 22, 16],
        },
    },
    {
        "id": "comet",
        "name": "Comet Procession",
        "scene": "comet",
        "cursorKind": "comet",
        "glyph": "✧",
        "blurb": "Ice tails cross a violet dark. The cursor drags a short comet of its own.",
        "label": "COMET PROCESSION  ·  ICE TAILS  ·  VIOLET DUST",
        "charTag": "1NC0GN30 // PROCESSION RIG",
        "fontUi": "Orbitron",
        "fontMono": "JetBrains Mono",
        "cursorTheme": "Zoth-Hermetic",
        "gtkTheme": "Zoth-Hermetic",
        "scheme": "ZothComet",
        "schemeName": "Zoth Comet Procession",
        "konsole": "Zoth-Comet",
        "sound": "comet.wav",
        "freqs": [523.0, 659.0, 784.0],
        "wave": "saw",
        "cueSeconds": 1.15,
        "motif": [(0.00, 0.06, 392.0), (0.09, 0.06, 494.0), (0.18, 0.06, 587.0), (0.28, 0.06, 740.0), (0.40, 0.32, 988.0)],
        "palette": {
            "bg": "#05070E",
            "surface": "#101428",
            "primary": "#9FE7FF",
            "secondary": "#7A6CFF",
            "text": "#E7F8FF",
            "accent": "#C4B6FF",
            "specular": "#FFFFFF",
            "bgTop": [3, 6, 14],
            "bgMid": [12, 16, 40],
            "bgBot": [4, 4, 10],
            "nebulaA": [159, 231, 255],
            "nebulaB": [122, 108, 255],
            "charHigh": [230, 250, 255],
            "charMid": [120, 200, 235],
            "charLow": [18, 24, 58],
            "charRim": [180, 160, 255],
            "shadow": [8, 10, 24],
        },
    },
    {
        "id": "temple",
        "name": "Lunar Temple",
        "scene": "temple",
        "cursorKind": "pediment",
        "glyph": "☽",
        "blurb": "Moon-silver columns and a lapis pediment. The cue is a single bell.",
        "label": "LUNAR TEMPLE  ·  MOON SILVER  ·  LAPIS PEDIMENT",
        "charTag": "1NC0GN30 // TEMPLE RIG",
        "fontUi": "Cormorant Garamond",
        "fontMono": "DejaVu Sans Mono",
        "cursorTheme": "Zoth-Azoth-Gold",
        "gtkTheme": "Zoth-Azoth-Gold",
        "scheme": "ZothTemple",
        "schemeName": "Zoth Lunar Temple",
        "konsole": "Zoth-Temple",
        "sound": "temple.wav",
        "freqs": [392.0, 494.0, 587.0],
        "wave": "sine",
        "cueSeconds": 2.2,
        "motif": [(0.00, 0.75, 196.0), (0.90, 0.75, 247.0), (1.60, 0.40, 392.0)],
        "palette": {
            "bg": "#0A1020",
            "surface": "#152038",
            "primary": "#E7EEF6",
            "secondary": "#3D5A99",
            "text": "#F4F7FB",
            "accent": "#8EA6D8",
            "specular": "#FFFFFF",
            "bgTop": [8, 12, 24],
            "bgMid": [16, 28, 52],
            "bgBot": [6, 8, 16],
            "nebulaA": [231, 238, 246],
            "nebulaB": [61, 90, 153],
            "charHigh": [248, 250, 255],
            "charMid": [168, 188, 220],
            "charLow": [20, 32, 58],
            "charRim": [142, 166, 216],
            "shadow": [8, 14, 28],
        },
    },
    {
        "id": "abyss",
        "name": "Abyssal Nave",
        "scene": "abyss",
        "cursorKind": "trident",
        "glyph": "⊕",
        "blurb": "A drowned nave in verdigris. Slow bands of water, and a low hull tone.",
        "label": "ABYSSAL NAVE  ·  VERDIGRIS  ·  DROWNED COLUMNS",
        "charTag": "1NC0GN30 // NAVE RIG",
        "fontUi": "Orbitron",
        "fontMono": "JetBrains Mono",
        "cursorTheme": "Zoth-Ghost-NullAI",
        "gtkTheme": "Zoth-Ghost-NullAI",
        "scheme": "ZothAbyss",
        "schemeName": "Zoth Abyssal Nave",
        "konsole": "Zoth-Abyss",
        "sound": "abyss.wav",
        "freqs": [49.0, 73.5, 98.0],
        "wave": "sine",
        "cueSeconds": 2.4,
        "motif": [(0.00, 1.7, 49.0), (0.35, 1.5, 61.7), (1.05, 1.1, 41.2)],
        "palette": {
            "bg": "#03110E",
            "surface": "#07201A",
            "primary": "#3DDC97",
            "secondary": "#147A62",
            "text": "#D5F5E8",
            "accent": "#8FF0C8",
            "specular": "#EFFFF6",
            "bgTop": [2, 10, 8],
            "bgMid": [6, 28, 22],
            "bgBot": [1, 6, 5],
            "nebulaA": [61, 220, 151],
            "nebulaB": [20, 122, 98],
            "charHigh": [214, 255, 236],
            "charMid": [40, 190, 130],
            "charLow": [6, 42, 32],
            "charRim": [143, 240, 200],
            "shadow": [2, 16, 12],
        },
    },
    {
        "id": "zodiac",
        "name": "Zodiac Armillary",
        "scene": "zodiac",
        "cursorKind": "houses",
        "glyph": "♈",
        "blurb": "Twelve houses on a copper ring, turning over a navy sky.",
        "label": "ZODIAC ARMILLARY  ·  TWELVE HOUSES  ·  COPPER RING",
        "charTag": "1NC0GN30 // HOUSE RIG",
        "fontUi": "Cinzel",
        "fontMono": "JetBrains Mono",
        "cursorTheme": "Zoth-Azoth-Gold",
        "gtkTheme": "Zoth-Azoth-Gold",
        "scheme": "ZothZodiac",
        "schemeName": "Zoth Zodiac Armillary",
        "konsole": "Zoth-Zodiac",
        "sound": "zodiac.wav",
        "freqs": [247.0, 311.0, 370.0],
        "wave": "triangle",
        "cueSeconds": 1.5,
        "motif": [(0.00, 0.05, 311.0), (0.12, 0.05, 311.0), (0.24, 0.05, 311.0), (0.48, 0.05, 370.0), (0.60, 0.05, 370.0), (0.72, 0.05, 370.0), (0.96, 0.05, 440.0), (1.08, 0.05, 440.0), (1.20, 0.14, 587.0)],
        "palette": {
            "bg": "#0C1224",
            "surface": "#1A140E",
            "primary": "#D4896A",
            "secondary": "#8C4E38",
            "text": "#F6E1D4",
            "accent": "#F0C2A4",
            "specular": "#FFF1E6",
            "bgTop": [8, 12, 28],
            "bgMid": [22, 16, 14],
            "bgBot": [6, 8, 16],
            "nebulaA": [212, 137, 106],
            "nebulaB": [240, 194, 164],
            "charHigh": [255, 228, 210],
            "charMid": [196, 112, 78],
            "charLow": [48, 24, 16],
            "charRim": [240, 180, 140],
            "shadow": [16, 10, 8],
        },
    },
)

CLASSIC_IDS = ("gold", "ghost", "matrix", "incognito")

ALIASES = {
    "ghostmode": "ghost",
    "stealth": "ghost",
    "amnesic": "ghost",
    "hacker": "matrix",
    "green": "matrix",
    "win11": "incognito",
    "windows": "incognito",
    "fluent": "incognito",
    "undercover": "incognito",
    "astrarium": "orrery",
    "clockwork": "orrery",
    "black-sun": "eclipse",
    "blacksun": "eclipse",
    "starchart": "vault",
    "star-chart": "vault",
    "parian": "marble",
    "procession": "comet",
    "lunar": "temple",
    "selene": "temple",
    "nave": "abyss",
    "verdigris": "abyss",
    "armillary": "zodiac",
    "24k": "gold",
    "24k-gold": "gold",
    "sanctum": "gold",
    "default": "gold",
}


def repo_root() -> Path:
    # .../usr/local/lib/zothos/hermetic_realities.py -> chroot root is parents[4]
    here = Path(__file__).resolve()
    return here.parents[4]


def catalog_path() -> Path:
    return repo_root() / "usr" / "share" / "zothos" / "realities" / "hermetic-realities.json"


def by_id(reality_id: str) -> dict | None:
    for item in REALITIES:
        if item["id"] == reality_id:
            return item
    return None


def known_ids() -> set[str]:
    return {item["id"] for item in REALITIES} | set(CLASSIC_IDS)


def normalize_mode(raw: str) -> str:
    token = (raw or "").strip().lower()
    token = ALIASES.get(token, token)
    if token in known_ids():
        return token
    return "gold"


def match_prompt(text: str) -> dict | None:
    """Return the single best reality, or None when the sentence is a tie or empty."""
    raw = (text or "").strip().lower()
    if not raw:
        return None
    scores: dict[str, int] = {}
    hits: dict[str, list[str]] = {}
    for phrase, reality_id in KEYWORDS:
        if phrase in raw:
            weight = 2 if " " in phrase else 1
            scores[reality_id] = scores.get(reality_id, 0) + weight
            hits.setdefault(reality_id, []).append(phrase)
    if not scores:
        return None
    ranked = sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))
    best_id, best_score = ranked[0]
    second = ranked[1][1] if len(ranked) > 1 else 0
    if best_score <= second:
        return None
    item = by_id(best_id)
    name = item["name"] if item else best_id
    return {
        "id": best_id,
        "name": name,
        "score": best_score,
        "hits": hits.get(best_id, []),
        "via": "keywords",
    }


def _ollama_models() -> list[str]:
    try:
        with urllib.request.urlopen("http://127.0.0.1:11434/api/tags", timeout=1.5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return []
    names = []
    for row in payload.get("models") or []:
        name = row.get("name") or ""
        if name:
            names.append(name)
    return names


def _pick_model(installed: list[str]) -> str | None:
    preferred = os.environ.get("ZOTH_REALITY_MODEL") or ""
    order = [preferred, "zoth-model", "qwen2.5:1.5b", "llama3.2:1b", "qwen2.5:0.5b"]
    for want in order:
        if not want:
            continue
        for have in installed:
            if have == want or have.startswith(want + ":") or have.split(":")[0] == want.split(":")[0] and want in have:
                return have
    return installed[0] if installed else None


def ollama_pick(text: str, timeout: float = 8.0) -> str | None:
    """Ask the local Ollama daemon to choose one catalog id. Never leaves the machine."""
    installed = _ollama_models()
    model = _pick_model(installed)
    if not model:
        return None
    ids = ", ".join([item["id"] for item in REALITIES] + list(CLASSIC_IDS))
    prompt = (
        "Choose one ZothOS desktop reality for the request. "
        f"Reply with only one id from this list: {ids}.\n"
        f"Request: {text.strip()[:500]}"
    )
    body = json.dumps({
        "model": model,
        "prompt": prompt,
        "stream": False,
        "options": {"temperature": 0},
    }).encode("utf-8")
    req = urllib.request.Request(
        "http://127.0.0.1:11434/api/generate",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    answer = str(payload.get("response") or "").strip().lower().split()
    if not answer:
        return None
    token = answer[0].strip(".,:;\"'`")
    if token in known_ids():
        return token
    return None


def resolve_prompt(text: str, allow_ollama: bool = True) -> dict | None:
    hit = match_prompt(text)
    if hit:
        return hit
    if not allow_ollama:
        return None
    picked = ollama_pick(text)
    if not picked:
        return None
    item = by_id(picked)
    return {
        "id": picked,
        "name": item["name"] if item else picked,
        "score": 0,
        "hits": [],
        "via": "ollama",
    }


def _hex_to_rgb(value: str) -> tuple[int, int, int]:
    clean = value.lstrip("#")
    number = int(clean, 16)
    return (number >> 16) & 255, (number >> 8) & 255, number & 255


def _rgb_csv(rgb: tuple[int, int, int]) -> str:
    return f"{rgb[0]},{rgb[1]},{rgb[2]}"


def color_scheme_text(item: dict) -> str:
    pal = item["palette"]
    bg = _hex_to_rgb(pal["bg"])
    surface = _hex_to_rgb(pal["surface"])
    primary = _hex_to_rgb(pal["primary"])
    text = _hex_to_rgb(pal["text"])
    accent = _hex_to_rgb(pal["accent"])
    dim = tuple(max(0, c // 2) for c in text)
    window = _rgb_csv(bg)
    alt = _rgb_csv(surface)
    fg = _rgb_csv(text)
    pri = _rgb_csv(primary)
    acc = _rgb_csv(accent)
    muted = _rgb_csv(dim)
    ink = window
    groups = ("Button", "Complementary", "Header", "Tooltip", "View", "Window")
    chunks = [
        "[ColorEffects:Disabled]",
        "Color=56,56,56",
        "ColorAmount=0",
        "ColorEffect=0",
        "ContrastAmount=0.65",
        "ContrastEffect=1",
        "IntensityAmount=0.1",
        "IntensityEffect=2",
        "",
        "[ColorEffects:Inactive]",
        "ChangeSelectionColor=true",
        "Color=112,111,110",
        "ColorAmount=0.025",
        "ColorEffect=2",
        "ContrastAmount=0.1",
        "ContrastEffect=2",
        "Enable=false",
        "IntensityAmount=0",
        "IntensityEffect=0",
        "",
    ]
    for name in groups:
        chunks.extend([
            f"[Colors:{name}]",
            f"BackgroundAlternate={alt}",
            f"BackgroundNormal={window}",
            f"ForegroundActive={fg}",
            f"ForegroundInactive={muted}",
            f"ForegroundLink={pri}",
            "ForegroundNegative=255,90,96",
            f"ForegroundNeutral={acc}",
            f"ForegroundNormal={fg}",
            "ForegroundPositive=80,200,140",
            f"ForegroundVisited={pri}",
            f"DecorationFocus={pri}",
            f"DecorationHover={acc}",
            "",
        ])
    chunks.extend([
        "[Colors:Selection]",
        f"BackgroundAlternate={pri}",
        f"BackgroundNormal={pri}",
        f"ForegroundActive={ink}",
        f"ForegroundInactive={ink}",
        f"ForegroundLink={ink}",
        "ForegroundNegative=255,90,96",
        f"ForegroundNeutral={acc}",
        f"ForegroundNormal={ink}",
        "ForegroundPositive=10,40,24",
        f"ForegroundVisited={ink}",
        f"DecorationFocus={acc}",
        f"DecorationHover={acc}",
        "",
        "[General]",
        f"ColorScheme={item['scheme']}",
        f"Name={item['schemeName']}",
        f"accentColor={pri}",
        "",
    ])
    return "\n".join(chunks)


def write_color_schemes(directory: Path) -> list[Path]:
    directory.mkdir(parents=True, exist_ok=True)
    written = []
    for item in REALITIES:
        path = directory / f"{item['scheme']}.colors"
        path.write_text(color_scheme_text(item), encoding="utf-8")
        written.append(path)
    return written


def _sample(wave_name: str, phase: float) -> float:
    if wave_name == "triangle":
        return 2.0 * abs(2.0 * ((phase / (2 * math.pi)) % 1.0) - 1.0) - 1.0
    if wave_name == "saw":
        return 2.0 * ((phase / (2 * math.pi)) % 1.0) - 1.0
    return math.sin(phase)


def write_cue(path: Path, freqs: list[float], wave_name: str, seconds: float = 0.7) -> None:
    notes = [(0.0, seconds, freq) for freq in freqs]
    write_pattern(path, notes, wave_name, seconds)


def write_pattern(path: Path, notes: list[tuple], wave_name: str, seconds: float) -> None:
    rate = 22050
    frames = int(rate * seconds)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "w") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        chunk = bytearray()
        for i in range(frames):
            t = i / rate
            sample = 0.0
            for start, dur, freq in notes:
                if t < start or t >= start + dur or dur <= 0:
                    continue
                local = (t - start) / dur
                env = math.sin(math.pi * min(1.0, max(0.0, local)))
                sample += _sample(wave_name, 2 * math.pi * freq * (t - start)) * env
            sample = max(-1.0, min(1.0, sample * 0.28))
            chunk += struct.pack("<h", int(sample * 32767))
        handle.writeframes(bytes(chunk))


def write_cues(directory: Path) -> list[Path]:
    written = []
    for item in REALITIES:
        path = directory / item["sound"]
        motif = item.get("motif")
        if motif:
            write_pattern(path, motif, item["wave"], float(item.get("cueSeconds") or 1.6))
        else:
            write_cue(path, item["freqs"], item["wave"])
        written.append(path)
    return written


def catalog_document() -> dict:
    rows = []
    for item in REALITIES:
        rows.append({
            "id": item["id"],
            "name": item["name"],
            "scene": item["scene"],
            "cursorKind": item["cursorKind"],
            "glyph": item["glyph"],
            "blurb": item["blurb"],
            "label": item["label"],
            "charTag": item["charTag"],
            "fontUi": item["fontUi"],
            "fontMono": item["fontMono"],
            "cursorTheme": item["cursorTheme"],
            "gtkTheme": item["gtkTheme"],
            "scheme": item["scheme"],
            "schemeName": item["schemeName"],
            "konsole": item["konsole"],
            "sound": item["sound"],
            "freqs": item["freqs"],
            "palette": {
                "bg": item["palette"]["bg"],
                "surface": item["palette"]["surface"],
                "primary": item["palette"]["primary"],
                "secondary": item["palette"]["secondary"],
                "text": item["palette"]["text"],
                "accent": item["palette"]["accent"],
            },
            "primaryRgb": list(item["palette"]["nebulaA"]),
        })
    return {"schema": SCHEMA, "realities": rows, "classics": list(CLASSIC_IDS)}


def write_catalog(path: Path | None = None) -> Path:
    target = path or catalog_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(catalog_document(), indent=2) + "\n", encoding="utf-8")
    return target


def _triple(rgb) -> str:
    return ", ".join(str(int(c)) for c in rgb)


def _swatch(rgb) -> str:
    return "#%02x%02x%02x" % tuple(int(c) for c in rgb)


def qml_profile_block() -> str:
    lines = []
    for item in REALITIES:
        pal = item["palette"]
        spec = _hex_to_rgb(pal["specular"])
        secondary = _hex_to_rgb(pal["secondary"])
        accent = _hex_to_rgb(pal["accent"])
        facet = [
            _swatch(tuple(max(0, c // 5) for c in pal["charLow"])),
            _swatch(pal["charLow"]),
            _swatch(tuple(min(255, c + 20) for c in pal["charLow"])),
            _swatch(pal["charMid"]),
            _swatch(tuple(min(255, c + 24) for c in pal["charMid"])),
            _swatch(pal["nebulaA"]),
            _swatch(pal["charHigh"]),
            _swatch(spec),
        ]
        lut = ", ".join(f'"{swatch}"' for swatch in facet)
        lines.append(
            "        \"%s\": {\n"
            "            id: \"%s\",\n"
            "            scene: \"%s\",\n"
            "            cursorKind: \"%s\",\n"
            "            label: \"%s\",\n"
            "            charTag: \"%s\",\n"
            "            bgTop: [%s],\n"
            "            bgMid: [%s],\n"
            "            bgBot: [%s],\n"
            "            nebulaA: [%s],\n"
            "            nebulaB: [%s],\n"
            "            primary: [%s],\n"
            "            secondary: [%s],\n"
            "            specular: [%s],\n"
            "            shadow: [%s],\n"
            "            accent: [%s],\n"
            "            charHigh: [%s],\n"
            "            charMid: [%s],\n"
            "            charLow: [%s],\n"
            "            charRim: [%s],\n"
            "            facetLUT: [%s]\n"
            "        }" % (
                item["id"], item["id"], item["scene"], item["cursorKind"],
                item["label"], item["charTag"],
                _triple(pal["bgTop"]), _triple(pal["bgMid"]), _triple(pal["bgBot"]),
                _triple(pal["nebulaA"]), _triple(pal["nebulaB"]),
                _triple(pal["nebulaA"]), _triple(secondary), _triple(spec),
                _triple(pal["shadow"]), _triple(accent),
                _triple(pal["charHigh"]), _triple(pal["charMid"]),
                _triple(pal["charLow"]), _triple(pal["charRim"]),
                lut,
            )
        )
    return ",\n".join(lines)


def shell_env(reality_id: str) -> str:
    import shlex
    item = by_id(reality_id)
    if item is None:
        raise SystemExit(f"unknown reality: {reality_id}")
    pal = item["palette"]
    fields = {
        "Z_ID": item["id"],
        "Z_NAME": item["name"],
        "Z_GLYPH": item["glyph"],
        "Z_BLURB": item["blurb"],
        "Z_SCHEME": item["scheme"],
        "Z_CURSOR": item["cursorTheme"],
        "Z_GTK": item["gtkTheme"],
        "Z_FONT_UI": item["fontUi"],
        "Z_FONT_MONO": item["fontMono"],
        "Z_BG": pal["bg"],
        "Z_FG": pal["text"],
        "Z_PRIMARY": pal["primary"],
        "Z_KONSOLE": item["konsole"],
        "Z_SOUND": item["sound"],
        "Z_TITLE": item["blurb"],
    }
    return "\n".join(f"{key}={shlex.quote(value)}" for key, value in fields.items()) + "\n"


def _mode_bin() -> Path:
    return Path(__file__).resolve().parents[2] / "bin" / "zoth-mode"


def apply_reality(reality_id: str) -> int:
    if reality_id not in known_ids():
        print(f"unknown reality: {reality_id}", file=sys.stderr)
        return 1
    binary = _mode_bin()
    if not binary.is_file():
        installed = shutil.which("zoth-mode")
        if not installed:
            print("zoth-mode is not on this machine.", file=sys.stderr)
            return 1
        binary = Path(installed)
    proc = subprocess.run([str(binary), reality_id])
    return proc.returncode


def cmd_prompt(text: str, dry_run: bool, allow_ollama: bool) -> int:
    chosen = resolve_prompt(text, allow_ollama=allow_ollama)
    if not chosen:
        print("No single reality matched that sentence.")
        print("Try one of: " + ", ".join(item["id"] for item in REALITIES))
        print("Or name gold, ghost, matrix, or incognito.")
        return 2
    via = chosen["via"]
    print(f"{chosen['id']}\t{chosen['name']}\tvia {via}")
    if dry_run:
        return 0
    return apply_reality(chosen["id"])


def cmd_ask(allow_ollama: bool) -> int:
    text = ""
    for argv in (
        ["kdialog", "--title", "Zoth desktop", "--inputbox", "Describe the desktop you want"],
        ["zenity", "--entry", "--title=Zoth desktop", "--text=Describe the desktop you want"],
    ):
        if shutil.which(argv[0]):
            proc = subprocess.run(argv, capture_output=True, text=True)
            if proc.returncode == 0:
                text = (proc.stdout or "").strip()
            break
    if not text and sys.stdin.isatty():
        text = input("Describe the desktop: ").strip()
    if not text:
        print("No description was given.")
        return 2
    return cmd_prompt(text, dry_run=False, allow_ollama=allow_ollama)


def cmd_list() -> int:
    for item in REALITIES:
        pal = item["palette"]
        print(f"{item['id']:10} {item['glyph']}  {item['name']:22} {pal['primary']}  {item['fontUi']}")
    print("classics: " + ", ".join(CLASSIC_IDS))
    print("prompt:   zoth-reality prompt \"a lunar temple of silver and lapis\"")
    print("ask:      zoth-reality ask")
    return 0


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help", "help"):
        print(
            "zoth-reality list\n"
            "zoth-reality prompt \"sentence\" [--dry-run] [--no-ollama]\n"
            "zoth-reality ask\n"
            "zoth-reality env <id>\n"
            "zoth-reality apply <id>\n"
            "zoth-reality write-assets"
        )
        return 0 if args else 2
    command = args[0]
    if command == "list":
        return cmd_list()
    if command == "env" and len(args) >= 2:
        sys.stdout.write(shell_env(args[1]))
        return 0
    if command == "apply" and len(args) >= 2:
        return apply_reality(args[1])
    if command == "prompt":
        dry = "--dry-run" in args
        allow = "--no-ollama" not in args
        words = [part for part in args[1:] if part not in ("--dry-run", "--no-ollama")]
        return cmd_prompt(" ".join(words), dry_run=dry, allow_ollama=allow)
    if command == "ask":
        return cmd_ask(allow_ollama="--no-ollama" not in args)
    if command == "write-assets":
        write_catalog()
        root = repo_root()
        write_color_schemes(root / "usr" / "share" / "color-schemes")
        write_cues(root / "usr" / "share" / "sounds" / "zothos")
        print(catalog_path())
        return 0
    if command == "qml":
        print(qml_profile_block())
        return 0
    print(f"unknown command: {command}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
