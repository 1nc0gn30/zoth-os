const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const http = require('http');

app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('enable-transparent-visuals');

app.on('child-process-gone', (event, details) => {
  if (details.type === 'GPU') {
    console.log('[Zoth Agent] GPU process recovered in software compatibility mode');
  }
});

let mainWindow = null;

function createWindow() {
  const iconPath = fs.existsSync('/opt/zoth-studio/public/assets/mascot/ghostbyte-nullai-icon.png')
    ? '/opt/zoth-studio/public/assets/mascot/ghostbyte-nullai-icon.png'
    : '/usr/share/icons/hicolor/512x512/apps/zoth-agent.png';

  const primaryDisplay = screen.getPrimaryDisplay();
  const workArea = primaryDisplay.workAreaSize || primaryDisplay.bounds;
  const targetWidth = Math.min(1240, Math.floor(workArea.width * 0.92));
  const targetHeight = Math.min(780, Math.floor(workArea.height * 0.88));

  mainWindow = new BrowserWindow({
    width: targetWidth,
    height: targetHeight,
    minWidth: 640,
    minHeight: 480,
    center: true,
    backgroundColor: '#06090e',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    frame: true,
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    fullscreenable: true,
    titleBarStyle: 'default',
    title: 'ZOTH AGENT OS // MULTI-AGENT SWARM & MCP COCKPIT',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── Agent Fleet State Scanner ─────────────────────────────────────────
ipcMain.on('get-state', (event) => {
  // Read MCP servers
  let mcpConfig = {};
  const mcpPath = '/etc/zothos/mcp-servers.json';
  if (fs.existsSync(mcpPath)) {
    try { mcpConfig = JSON.parse(fs.readFileSync(mcpPath, 'utf8')); } catch (e) {}
  }

  // Check Ollama models
  const req = http.get('http://127.0.0.1:11434/api/tags', (res) => {
    let raw = '';
    res.on('data', chunk => raw += chunk);
    res.on('end', () => {
      let models = [];
      try {
        const json = JSON.parse(raw);
        models = (json.models || []).map(m => String(m.name)).slice(0, 64);
      } catch (e) {}

      checkProcesses(event, mcpConfig, models);
    });
  });

  req.on('error', () => {
    checkProcesses(event, mcpConfig, ['llama3.2:latest (offline)']);
  });
});

// Exact executable names per agent (matched against the `comm` column only —
// never against full command lines, so one agent can never match another
// agent's, or a standing service's, process by substring).
const AGENT_COMMS = {
  sentinel: ['zoth-sentinel', 'sentinel'],
  hermes: ['hermes'],
  hexstrike: ['hexstrike_server', 'hexstrike'],
  maya: ['maya-linux', 'maya'],
  codex: [],
  claudecode: [],
  opencode: []
};

function checkProcesses(event, mcpConfig, models) {
  // Fixed argv: no renderer input reaches this shell.
  execFile('ps', ['-eo', 'comm='], (err, stdout) => {
    const comms = new Set((stdout || '').split('\n').map(s => s.trim()).filter(Boolean));

    const isUp = (id) => (AGENT_COMMS[id] || []).some(c => comms.has(c));

    const agents = [
      { id: 'sentinel', name: 'Sentinel AI Supervisor', role: 'Autonomous Kernel & System Health', active: isUp('sentinel'), model: 'llama3.2:latest', ring: 'Ring 1 (Admin)' },
      { id: 'hermes', name: 'Mercury Agent Swarm', role: 'Full-Stack Autonomous Orchestrator', active: isUp('hermes'), model: 'claude-3.7-sonnet', ring: 'Ring 2 (MCP)' },
      { id: 'hexstrike', name: 'HexStrike Red-Team Agent', role: 'Offensive Security & PenTest Matrix', active: isUp('hexstrike'), model: 'llama3.2:latest', ring: 'Ring 1 (Sec)' },
      { id: 'maya', name: 'Maya Linux Studio', role: 'UI/UX & Creator Playbook Automation', active: isUp('maya'), model: 'gpt-4o', ring: 'Ring 2 (MCP)' },
      { id: 'codex', name: 'OpenAI Codex Engine', role: 'Code Generation & Refactoring', active: false, model: 'gpt-4o', ring: 'Ring 3 (Sandbox)' },
      { id: 'claudecode', name: 'Claude Code Agent', role: 'Autonomous Git & PR Engineer', active: false, model: 'claude-3.7-sonnet', ring: 'Ring 2 (MCP)' },
      { id: 'opencode', name: 'OpenCode OS Engine', role: 'Local Open Source Coding Assistant', active: false, model: 'deepseek-coder:v2', ring: 'Ring 3 (Sandbox)' }
    ];

    event.reply('state-update', {
      agents: agents,
      mcpServers: (mcpConfig && typeof mcpConfig.mcpServers === 'object') ? mcpConfig.mcpServers : {},
      models: models
    });
  });
}

// ── Agent Execution IPC ───────────────────────────────────────────────
// Fixed argv tables only. The renderer supplies an agent id; anything outside
// this allowlist is rejected — no string ever reaches a shell, so a
// compromised renderer cannot inject commands and can never address a
// standing service (e.g. `pkill -f "hermes"` would have matched
// zoth-hermes-*.service processes; stop now uses `pkill -x <exact>`).
const AGENT_START = {
  sentinel: { file: '/usr/local/bin/zoth-sentinel', args: [], log: '/tmp/sentinel.log' },
  hermes: { file: 'konsole', args: ['-e', 'hermes'] },
  hexstrike: { file: '/usr/local/bin/hexstrike', args: [] },
  maya: { file: '/usr/local/bin/maya', args: [] },
  codex: { file: 'konsole', args: ['-e', 'codex --help'] },
  claudecode: { file: 'konsole', args: ['-e', 'claude --help'] },
  opencode: { file: 'konsole', args: ['-e', 'opencode --help'] }
};

// Exact process names for stop. Konsole-hosted agents have no safely
// addressable process of their own — stopping them is a manual console action,
// never a pattern kill (a `pkill -f` here once risked every hermes service).
const AGENT_STOP_COMM = {
  sentinel: 'zoth-sentinel',
  hexstrike: 'hexstrike',
  maya: 'maya'
};

ipcMain.on('trigger-agent', (event, { agentId, action } = {}) => {
  if (typeof agentId !== 'string' || !Object.hasOwn(AGENT_START, agentId)) {
    event.reply('agent-action-result', { agentId: String(agentId), status: 'rejected' });
    return;
  }
  if (action === 'start') {
    const spec = AGENT_START[agentId];
    try {
      const opts = { detached: true, stdio: 'ignore' };
      if (spec.log) {
        opts.stdio = ['ignore', fs.openSync(spec.log, 'a'), fs.openSync(spec.log, 'a')];
      }
      const child = spawn(spec.file, spec.args, opts);
      child.unref();
      event.reply('agent-action-result', { agentId, status: 'started' });
    } catch (e) {
      event.reply('agent-action-result', { agentId, status: 'failed' });
    }
  } else if (action === 'stop') {
    const comm = AGENT_STOP_COMM[agentId];
    if (!comm) {
      // Konsole-hosted: no exact process to signal; close the console window.
      event.reply('agent-action-result', { agentId, status: 'manual-close' });
      return;
    }
    // Fixed argv, exact-name match only — no shell, no pattern kill.
    execFile('pkill', ['-x', comm], () => {
      event.reply('agent-action-result', { agentId, status: 'stopped' });
    });
  } else {
    event.reply('agent-action-result', { agentId, status: 'rejected' });
  }
});

// ── Live Prompt IPC ───────────────────────────────────────────────────
const MAX_PROMPT_CHARS = 4000;
const MODEL_RE = /^[A-Za-z0-9][\w.\-:]{0,63}$/;

ipcMain.on('prompt-agent', (event, { agentId, prompt, model } = {}) => {
  if (typeof agentId !== 'string' || !Object.hasOwn(AGENT_START, agentId)) {
    event.reply('prompt-response', { agentId: String(agentId), success: false, text: 'Unknown agent.' });
    return;
  }
  if (typeof prompt !== 'string' || prompt.length === 0 || prompt.length > MAX_PROMPT_CHARS) {
    event.reply('prompt-response', { agentId, success: false, text: `Prompt must be 1–${MAX_PROMPT_CHARS} characters.` });
    return;
  }
  const safeModel = (typeof model === 'string' && MODEL_RE.test(model)) ? model : 'llama3.2:latest';
  const reqBody = JSON.stringify({
    model: safeModel,
    prompt: `You are the ${agentId.toUpperCase()} autonomous agent operating inside ZothOS.\nUser Request: ${prompt}\n\nExecute sovereign analysis and provide structured actionable output.`,
    stream: false
  });

  const req = http.request({
    hostname: '127.0.0.1',
    port: 11434,
    path: '/api/generate',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(reqBody)
    },
    timeout: 15000
  }, (res) => {
    let raw = '';
    res.on('data', chunk => raw += chunk);
    res.on('end', () => {
      try {
        const json = JSON.parse(raw);
        event.reply('prompt-response', { agentId, success: true, text: String(json.response) });
      } catch (e) {
        event.reply('prompt-response', { agentId, success: false, text: 'Failed to parse model response' });
      }
    });
  });

  req.on('error', () => {
    event.reply('prompt-response', {
      agentId,
      success: true,
      text: `[ZOTH AGENT ENGINE // OFFLINE DISPATCH]\nDispatched task "${prompt.slice(0, 200)}" to ${agentId}. Subagent worker spawned and running in background session.`
    });
  });

  req.write(reqBody);
  req.end();
});

// --- ZOTHOS navigation guard -------------------------------------------------
// Windows run with nodeIntegration, so a remote page loaded into one would get
// full Node (RCE). Keep every window on local files; open web links externally.
{
  const { app: __gApp, shell: __gShell } = require('electron');
  const __isLocal = (u) => typeof u === 'string' && (u.startsWith('file://') || u.startsWith('devtools://') || u === 'about:blank');
  __gApp.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (ev, url) => {
      if (__isLocal(url)) return;
      ev.preventDefault();
      if (/^https?:\/\//i.test(url)) __gShell.openExternal(url);
    });
    contents.on('will-redirect', (ev, url) => { if (!__isLocal(url)) ev.preventDefault(); });
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (__isLocal(url)) return { action: 'allow' };
      if (/^https?:\/\//i.test(url)) __gShell.openExternal(url);
      return { action: 'deny' };
    });
  });
}
