# 🜂 ZOTH APPIMAGES
> Sovereign Standalone Application & AppImage Registry for ZOTHOS Linux.

This repository maintains verified AppImages, binaries, and desktop launchers for ZOTHOS. When a user runs ZOTHOS, they can install any AppImage on demand with automatic desktop shortcut integration.

---

## ⚡ Available Applications

| App ID | Name | Category | Description |
|---|---|---|---|
| `burpsuite` | Burp Suite Community | Security | Web security and pentesting framework |
| `caido` | Caido Pentesting | Security | Fast, lightweight web audit proxy |
| `obsidian` | Obsidian | Knowledge | Local-first markdown knowledge graph |
| `ghidra` | Ghidra SRE | Reversing | NSA software reverse engineering suite |
| `beekeeper-studio`| Beekeeper Studio | Database | Clean GUI for Postgres, MySQL, SQLite |
| `postman` | Postman API | Development | API testing and requests builder |
| `codium` | VSCodium | Development | Open source telemetry-free code editor |
| `zed` | Zed | Development | Blazing-fast Rust-based code editor |
| `wireshark` | Wireshark | Network | Deep packet inspection GUI |
| `zoth-studio` | Zoth Studio | AI / Security | Neural Hub and Tooling Suite |
| `maya-linux` | Maya Linux | Media | Motion screen recording and timeline |

---

## 🚀 Usage

```bash
# List available AppImages
zoth-appimage list

# Install an AppImage and pin to Desktop
zoth-appimage install obsidian
zoth-appimage install burpsuite
zoth-appimage install caido

# Check installed state
zoth-appimage status
zoth-appimage status obsidian

# Remove an AppImage (launchers only; cached payloads in /opt/appimages kept)
zoth-appimage remove obsidian
```

## 🛡 Security model (audited #100)

- The app id travels as `argv` and must match `^[A-Za-z0-9._-]+$` before
  `sudo`, `python3`, `curl`, or the filesystem are touched — a quote-breakout
  id exits 1 with zero privileged calls (covered by test).
- Catalog fields that become root-owned paths (`id`, `filename`,
  `desktop_name`, `icon`) are allowlisted (no `/`, no `..`); `.desktop`
  fields must contain no newlines; runners must contain no command
  substitution. A hostile catalog entry fails closed.
- Downloads are HTTPS-only; `system:` entries pin the package name to the same
  charset; archives extract with `--no-same-owner --no-same-permissions`.
- `.desktop` files and `/usr/local/bin` launchers are staged via temp files +
  `install(1)` — no catalog text ever enters a shell string.
