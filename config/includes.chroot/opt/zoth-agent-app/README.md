# Zoth Agent OS // Multi-Agent Swarm & MCP Cockpit

Electron desktop app (`v3.6.0`): 7-agent fleet dashboard with MCP registry and
Ollama-backed dispatch chat. On-demand via the desktop launcher — no standing
port, no daemon.

## Run

```sh
electron /opt/zoth-agent-app
```

## Security model (audited #098, 9.7/10 PASS)

- Renderer is untrusted: `nodeIntegration: false`, `contextIsolation: true`,
  `webSecurity: true`, no webviews, strict CSP (`script-src 'self'`, no inline
  handlers), all dynamic text inserted via `textContent`/`createTextNode`.
- `trigger-agent` takes only an allowlisted agent id. Starts use fixed
  `spawn(argv)` — no shell string exists anywhere on that path. Stops use
  `pkill -x <exact comm>` for daemon agents only; konsole-hosted agents report
  `manual-close` instead of a pattern kill (a `pkill -f` here once risked every
  standing `hermes` service process).
- `prompt-agent` validates agent id, caps prompts at 4000 chars, pins the model
  name to `/^[A-Za-z0-9][\w.\-:]{0,63}$/` (fallback `llama3.2:latest`), 15 s
  Ollama timeout, offline dispatch notice on connection failure.
- Fleet status matches exact executable names (`ps -eo comm=`), never command
  line substrings.
- Navigation guard: only `file://` loads in-window; `http(s)` opens externally.
- Chromium sandbox stays enabled (`--no-sandbox` removed); only
  `disable-gpu-sandbox`/`disable-dev-shm-usage` compat flags remain for
  bare-metal NVIDIA + small `/dev/shm`.

## Tests

```sh
node tests/test_main_guards.js   # main-process guards, fully stubbed (no shell)
```

Wrapped for CI in `tests/test_zoth_agent_app.py` (zoth-os repo).
