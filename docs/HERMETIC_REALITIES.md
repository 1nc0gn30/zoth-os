# Hermetic realities

ZothOS keeps four house realities: gold, ghost, matrix, and incognito. Eight more carry a hermetic space scene across the whole session. Each one changes the interactive desktop, the Plasma color scheme, the interface font, the monospace font, the cursor theme, the cursor reticle, and a short cue.

| Id | Name | What you see | Type | Cursor |
| --- | --- | --- | --- | --- |
| `orrery` | Astrarium Orrery | Brass orbits and a degree ring | Liberation Serif | Gold, open ring |
| `eclipse` | Black Sun Eclipse | Dark disk, silver corona | DejaVu Serif | Hermetic, broken ring |
| `vault` | Stellar Vault | Indigo chart, platinum ticks | JetBrains Mono | Matrix, survey cross |
| `marble` | Parian Court | Warm stone, fluted columns | Liberation Serif | Gold, column ticks |
| `comet` | Comet Procession | Ice tails, violet dust | JetBrains Mono | Hermetic, comet wedge |
| `temple` | Lunar Temple | Moon silver, lapis pediment | Liberation Serif | Gold, column ticks |
| `abyss` | Abyssal Nave | Verdigris bands | DejaVu Sans Mono | Ghost, diamond |
| `zodiac` | Zodiac Armillary | Twelve houses, copper ring | DejaVu Serif | Gold, open ring |

The fonts are the ones Debian already ships: Liberation, DejaVu, and JetBrains Mono. A missing face falls back. The cursor theme is one of the four Zoth cursor sets already on the image. The reticle drawn on the wallpaper is separate, and it changes with the reality.

## Apply one

```bash
zoth-mode temple
zoth-reality list
zoth-reality prompt "a lunar temple of silver and lapis"
zoth-reality ask
```

`zoth-reality ask` opens a KDialog or Zenity box when one of those is installed. Otherwise it reads a line from the terminal.

The sentence is matched on this machine. A clear phrase wins. A tie, or a sentence with no keyword, is sent to Ollama at `127.0.0.1:11434` and must come back as one of the reality ids. Nothing in that request is sent anywhere else. If Ollama is not running, the command says so and leaves the desktop as it is.

The desktop launcher is **Prompt the Desktop**.

The live wallpaper reads the active reality from the cursor daemon on `127.0.0.1:9989`. A local page can also `POST /reality` with `{"prompt":"..."}` or `{"mode":"temple"}`. That socket accepts only loopback clients.

## Files

- Catalog and matcher: `config/includes.chroot/usr/local/lib/zothos/hermetic_realities.py`
- Command: `config/includes.chroot/usr/local/bin/zoth-reality`
- Wallpaper scenes: `config/includes.chroot/usr/share/plasma/wallpapers/org.zothos.interactive/contents/ui/main.qml`
- Color schemes: `config/includes.chroot/usr/share/color-schemes/ZothOrrery.colors` and the seven beside it
- Cues: `config/includes.chroot/usr/share/sounds/zothos/*.wav`

`zoth-mode` still owns gold, ghost, matrix, and incognito. The eight new ids go through the same command.
