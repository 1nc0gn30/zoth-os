# Hermetic realities

ZothOS keeps four house realities: gold, ghost, matrix, and incognito. Eight more carry a hermetic space scene across the whole session. Each one changes the interactive desktop, the Plasma color scheme, the interface font, the monospace font, the cursor theme, the cursor reticle, and a short cue.

| Id | Name | Room | Type | Cursor | Cue |
| --- | --- | --- | --- | --- | --- |
| `orrery` | Astrarium Orrery | Degree ring, stone plinth, three orbits | Cinzel | Nested armillary arcs | Clock ticks, then a higher note |
| `eclipse` | Black Sun Eclipse | Horizon, black disk, corona | Orbitron | Broken ring | Held low tone, then a high spark |
| `vault` | Stellar Vault | Dome, converging floor, seven-star chart | Orbitron | Sextant | Short rising ticks |
| `marble` | Parian Court | Pediment and six fluted columns | Cormorant Garamond | Three flutes | Long warm fifth |
| `comet` | Comet Procession | Four ice heads on a processional arc | Orbitron | Two-stroke wedge | Fast rising sweep |
| `temple` | Lunar Temple | Steps, moon, five columns | Cormorant Garamond | Pediment | Two slow notes, then a higher one |
| `abyss` | Abyssal Nave | Broken columns under moving water | Orbitron | Trident | Slow descending drone |
| `zodiac` | Zodiac Armillary | Twelve houses on a copper ring | Cinzel | Twelve-house spoke | Three groups of ticks |

Interface type is Cinzel, Cormorant Garamond, or Orbitron. Those three faces ship with the image under `usr/share/fonts/truetype/zothos/`, under the SIL Open Font License 1.1. Orbitron keeps its reserved font name. Monospace stays JetBrains Mono, Liberation Mono, or DejaVu Sans Mono. The cursor theme is still one of the four Zoth cursor sets. The reticle drawn on the wallpaper is separate, and each reality draws its own.

## Apply one

```bash
zoth-mode temple
zoth-reality list
zoth-reality prompt "a lunar temple of silver and lapis"
zoth-reality ask
```

The wallpaper has an Ask plate along the bottom of the desktop. A sentence from that plate is posted to `http://127.0.0.1:9989/reality`. The daemon answers with the reality id and its name, and the wallpaper switches. `zoth-reality ask` still opens a KDialog or Zenity box when one of those is installed. Otherwise it reads a line from the terminal.

The sentence is matched on this machine. A clear phrase wins. A tie, or a sentence with no keyword, is sent to Ollama at `127.0.0.1:11434` and must come back as one of the reality ids. Nothing in that request is sent anywhere else. If Ollama is not running, the command says so and leaves the desktop as it is.

The desktop launcher is **Prompt the Desktop**.

The live wallpaper reads the active reality from the cursor daemon on `127.0.0.1:9989`. A local page can also `POST /reality` with `{"prompt":"..."}` or `{"mode":"temple"}`. That socket accepts only loopback clients.

## Files

- Catalog and matcher: `config/includes.chroot/usr/local/lib/zothos/hermetic_realities.py`
- Command: `config/includes.chroot/usr/local/bin/zoth-reality`
- Wallpaper scenes: `config/includes.chroot/usr/share/plasma/wallpapers/org.zothos.interactive/contents/ui/main.qml`
- Color schemes: `config/includes.chroot/usr/share/color-schemes/ZothOrrery.colors` and the seven beside it
- Cues: `config/includes.chroot/usr/share/sounds/zothos/*.wav`
- Faces: `config/includes.chroot/usr/share/fonts/truetype/zothos/`

`zoth-mode` still owns gold, ghost, matrix, and incognito. The eight new ids go through the same command.
