# Zoth Desktop Pet HUD // Sovereign Companion (`v1.1.0`)

On-demand Electron desktop companion (340×480 always-on-top pet): live cursor
tracking via the cursor daemon (UDP 127.0.0.1 + shm fallback + screen API),
system telemetry, 20-familiar gallery, spell casting through a fixed allowlist,
Ollama chat, and tool launching. No standing port, no daemon.

## Run

```sh
electron /opt/zoth-desktop-pet
```

## Security model (audited #114, 9.7/10 PASS)

- Renderer is untrusted: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'`, inline
  styles allowed, no inline handlers — all `onclick`/`onerror` converted to
  delegation), `escapeHtml` on dynamic text, `safeColor` allowlist for CSS
  contexts (escaping alone does not neutralize a `style=""` injection),
  delegated avatar fallback.
- `launch-app` is pinned to its catalog map — the old `nohup ${appName}`
  fallback (any charset-valid binary) is gone; unknown ids are ignored.
- `run-spell` was already an exact-string allowlist (untouched, covered by test).
- `speak-text` keeps its quote/backtick/dollar stripping plus voice-charset
  and pitch/speed clamps; `move-pet-window` validates finite deltas (±500px
  per event); `save-pet-config` strips prototype-pollution keys;
  `query-pet-ai` caps prompts at 4000 chars with a shaped pet-profile check.
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-dev-shm-usage` + transparent-visuals compat flags remain.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell)
```

Wrapped for CI in `tests/test_zoth_desktop_pet.py` (zoth-os repo).
