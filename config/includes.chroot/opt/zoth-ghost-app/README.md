# Zoth Ghost Ops // Sovereign Privacy Console (`v4.1.0`)

On-demand Electron app: Tor cloak switching, AnonSurf status, MAC spoofing,
panic scrub, circuit rotation, live interface inventory. No standing port, no
daemon (the system `zoth-ghost.service` stays off unless the owner enables it).

## Run

```sh
electron /opt/zoth-ghost-app
```

## Security model (audited #121, 9.6/10 PASS)

- Renderer is untrusted: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'`, no inline
  handlers — all `onclick` converted to `data-action` delegation),
  `escapeHtml` on interface names/MACs (system-enumerated text, not trusted).
- `ghost-spoof-mac` validates the interface name (charset + `..` reject —
  fail-closed before any shell) then runs the fixed macchanger/ip pipeline.
- All other actions are fixed command strings that take no renderer input
  (start/stop/circuit/scrub/status), asserted byte-exact in tests.
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-dev-shm-usage` + transparent-visuals compat flags remain.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell)
```

Wrapped for CI in `tests/test_zoth_ghost_app.py` (zoth-os repo).
