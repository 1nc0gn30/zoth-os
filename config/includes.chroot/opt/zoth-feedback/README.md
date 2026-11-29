# Zoth Feedback // Anonymous Sovereign Dispatcher (`v1.1.0`)

On-demand Electron window: anonymous feedback form spooled to
`~/.zoth/feedback/` with optional HTTPS relay. No standing port, no daemon.

## Run

```sh
electron /opt/zoth-feedback
```

Optional relay endpoint (one HTTPS URL, nothing else is honored):

```sh
printf '%s' 'https://relay.example.com/feedback' > ~/.zoth/feedback_webhook
```

## Security model (audited #118, 9.6/10 PASS)

- Renderer is untrusted: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'` — the
  inline form handler was extracted to `feedback.js`), no inline handlers
  (the form already used `addEventListener`).
- The bridge actually works now: the page previously gated IPC on
  `window.require`, which never exists in a context-isolated window, so every
  submission silently fell into a fake "spooled" success without saving
  anything. The gate now calls the preload bridge directly.
- Main process: field caps (type 64 / subject 200 / message 20000 chars),
  hostile payload shapes rejected safely, prototype pollution stripped by
  construction (explicit field picking).
- Relay: only `https:` URLs from the endpoint file, validated with the URL
  parser, handed to `curl` as argv — no shell string anywhere on the path
  (the old interpolated `curl … "${url}"` is gone).
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-dev-shm-usage` + transparent-visuals compat flags remain.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell,
                                 # temp HOME so the real ~/.zoth is untouched)
```

Wrapped for CI in `tests/test_zoth_feedback.py` (zoth-os repo).
