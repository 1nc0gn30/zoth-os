# Zoth AI Stack // Neural Compute & Agent Harness Cockpit

Electron desktop app (`v3.6.0`): 23-entry AI tool catalog with installed-state
probing, one-click terminal/GUI launch, and guided installers. On-demand via
the desktop launcher — no standing port, no daemon.

## Run

```sh
electron /opt/zoth-ai-stack-app
```

## Security model (audited #099, 9.7/10 PASS)

- Renderer is untrusted: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'`, no inline
  handlers — tabs + LAUNCH/INSTALL are delegated), all card text via
  `textContent`.
- `launch-ai-tool` takes only a catalog id. The old handler accepted any
  `[A-Za-z0-9._+-]{1,64}` binary name and shelled out to it — any system binary
  (`reboot`, `pkill`, …) was one compromised-renderer message away. Now:
  unknown id → `launch-complete { success: false }`, zero spawn; GUI tools via
  fixed detached `spawn(argv)`; terminal tools via
  `konsole --title … -e <catalog-cmd>` argv (no shell string anywhere).
- `install-ai-tool` re-pins the renderer-sent `{ id }` to the main-process
  catalog; `pkg` pipelines never leave the main process (the list reply is a
  display-only projection without `pkg`/`cmd`), and the installer runs as a
  single catalog-pinned `bash -c` under `konsole` argv.
- Installed-state probes use `execFile('/usr/bin/which', [catalogCmd])` —
  exact comm matching, never cmdline substrings.
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-dev-shm-usage` + transparent-visuals compat flags remain.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell)
```

Wrapped for CI in `tests/test_zoth_ai_stack_app.py` (zoth-os repo).
