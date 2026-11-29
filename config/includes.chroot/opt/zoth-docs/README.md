# Zoth Docs // Sovereign Documentation Codex (`v1.1.0`)

On-demand Electron window rendering the offline ZothOS knowledge codex
(`index.html` + `codex.js`, no network, no IPC). No standing port, no daemon.

## Run

```sh
electron /opt/zoth-docs
```

## Security model (audited #115, 9.6/10 PASS)

- Renderer is unprivileged: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'`, no inline
  handlers — the page's script was extracted to `codex.js` and all `onclick`
  converted to `data-action` delegation). The page uses zero Node APIs, so
  removing Node changes nothing functionally.
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-dev-shm-usage` + transparent-visuals compat flags remain.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell)
```

Wrapped for CI in `tests/test_zoth_docs.py` (zoth-os repo).
