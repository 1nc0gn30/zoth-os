# Zoth Cockpit Pro // Sovereign Operations Deck (Electron, `v2.6.0`)

On-demand desktop app: hardware/network telemetry, 14-daemon supervisor with
log viewer, 21-agent pantheon dispatch, reality-mode switching, tool launcher.
No standing port, no daemon.

## Run

```sh
electron /opt/zoth-cockpit-app
```

## Security model (audited #110, 9.7/10 PASS)

- Renderer is untrusted: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'`, styles
  inline-allowed, no inline handlers — all 29 `onclick`/`onerror` converted to
  delegation), all dynamic card text via `escapeHtml`/`textContent`, delegated
  avatar fallback.
- `launch-tool` is pinned to its catalog map — the old `nohup ${toolId}`
  fallback (any charset-valid binary) is gone; unknown ids are rejected.
- `kill-process` enforces a main-side protected set (`/proc` comm + cmdline):
  init, self, display stack, broadcast chain (OBS), standing daemons and the
  cockpit/Electron tree refuse with `Protected process`; the renderer-side
  greying is UX only.
- `switch-reality-mode` charset-gated to a fixed binary path;
  `dispatch-agent-prompt` validates agent id (≤ 64 chars) and caps prompts at
  4000 chars.
- `daemon-action`/`get-daemon-logs` stay catalog-pinned (fixed shell strings,
  renderer supplies only the daemon id + action enum).
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-dev-shm-usage` + transparent-visuals compat flags remain.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell)
```

Wrapped for CI in `tests/test_zoth_cockpit_app.py` (zoth-os repo).
