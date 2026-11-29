const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const { execFile, spawn } = require('child_process');
const fs = require('fs');

app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('enable-transparent-visuals');

app.on('child-process-gone', (event, details) => {
  if (details.type === 'GPU') {
    console.log('[Zoth AI Stack] GPU process recovered in software compatibility mode');
  }
});

let mainWindow = null;

const AI_TOOLS_DATABASE = [
  // Flagship Agents
  { id: 'hermes', name: 'Hermes Agent (Nous Research)', domain: 'Flagship Agents', desc: 'Nous Research Autonomous Tool-Calling Agent Harness & Swarm Orchestrator', cmd: 'hermes', pkg: '/usr/local/bin/hermes setup || pip3 install --break-system-packages hermes-agent', type: '1liner' },
  { id: 'cline', name: 'Cline (Autonomous Agent)', domain: 'Flagship Agents', desc: 'Cline.bot Open-Source Autonomous Coding Agent & CLI', cmd: 'cline', pkg: 'mkdir -p ~/.local && npm install -g --prefix ~/.local cline', type: '1liner' },
  { id: 'grok', name: 'Grok CLI (xAI)', domain: 'Flagship Agents', desc: 'xAI Grok Intelligence Terminal & Real-Time Search', cmd: 'grok', pkg: 'mkdir -p ~/.local && (npm install -g --prefix ~/.local @xai/grok-cli || pip install --user xai-grok)', type: '1liner' },
  { id: 'codex', name: 'Open Source Codex', domain: 'Flagship Agents', desc: 'OpenAI Autonomous Codex Coding & Refactoring Agent', cmd: 'codex', pkg: 'mkdir -p ~/.local && (npm install -g --prefix ~/.local @openai/codex || pip install --user openai-codex)', type: '1liner' },
  { id: 'claude', name: 'Claude Code (Anthropic)', domain: 'Flagship Agents', desc: 'Anthropic Sovereign Polyglot Agent Console', cmd: 'claude', pkg: 'curl --proto =https --tlsv1.2 -fsSL https://claude.ai/install.sh | bash', type: '1liner' },
  { id: 'opencode', name: 'OpenCode AI', domain: 'Flagship Agents', desc: 'Open-Source AI Pair Programmer & Codebase Inspector', cmd: 'opencode', pkg: 'mkdir -p ~/.local && (npm install -g --prefix ~/.local opencode-ai || pip install --user opencode-ai)', type: '1liner' },
  { id: 'agy', name: 'Google AGY', domain: 'Flagship Agents', desc: 'Google Antigravity SDK & Autonomous Agent Harness', cmd: 'agy', pkg: 'mkdir -p ~/.local && (npm install -g --prefix ~/.local @google/antigravity-sdk || pip install --user google-antigravity)', type: '1liner' },

  // Local LLM & Inference
  { id: 'ollama', name: 'Ollama (ollama.com)', domain: 'Local Inference', desc: 'Official Local LLM Daemon from ollama.com for Llama 3.2, DeepSeek, Qwen & Gemma', cmd: 'ollama', pkg: 'curl --proto =https --tlsv1.2 -fsSL https://ollama.com/install.sh | sh', type: '1liner' },
  { id: 'litellm', name: 'LiteLLM Proxy', domain: 'Local Inference', desc: 'Universal OpenAI-Compatible Proxy in Front of 100+ LLMs', cmd: 'litellm', pkg: '/opt/zothos-ai-env/bin/pip install litellm || pip3 install --user litellm', type: 'pip' },

  // Assistants & Drivers
  { id: 'aider', name: 'Aider AI', domain: 'Assistants & Drivers', desc: 'Git-Aware Terminal Pair Programmer for LLM Refactoring', cmd: 'aider', pkg: '/opt/zothos-ai-env/bin/pip install aider-chat || pip3 install --user aider-chat', type: 'pip' },
  { id: 'goose', name: 'Block Goose', domain: 'Assistants & Drivers', desc: 'Block Open-Source Autonomous Developer Agent', cmd: 'goose', pkg: 'curl -fsSL https://github.com/block/goose/releases/download/stable/goose-x86_64-unknown-linux-gnu.tar.gz | sudo tar -xz -C /usr/local/bin 2>/dev/null || curl --proto =https --tlsv1.2 -fsSL https://block.github.io/goose/install.sh | bash', type: '1liner' },
  { id: 'open-interpreter', name: 'Open Interpreter', domain: 'Assistants & Drivers', desc: 'Natural Language Code Execution Engine for Linux', cmd: 'interpreter', pkg: '/opt/zothos-ai-env/bin/pip install open-interpreter || pip3 install --user open-interpreter', type: 'pip' },
  { id: 'browser-use', name: 'Browser Use', domain: 'Assistants & Drivers', desc: 'Web Browser Driving & Automation Agent Core', cmd: 'browser-use', pkg: '/opt/zothos-ai-env/bin/pip install browser-use || pip3 install --user browser-use', type: 'pip' },

  // MCP & Tooling
  { id: 'zoth-mcp', name: 'Zoth Master MCP', domain: 'MCP & Tooling', desc: '3-Ring Model Context Protocol Registry & Server Hub', cmd: 'zoth-mcp-gui', pkg: 'zothos-core', type: 'system' },
  { id: 'fastmcp', name: 'FastMCP Toolkit', domain: 'MCP & Tooling', desc: 'Python MCP Server Toolkit for Rapid Tool Development', cmd: 'fastmcp', pkg: '/opt/zothos-ai-env/bin/pip install fastmcp || pip3 install --user fastmcp', type: 'pip' },

  // AI Security & Red Teaming
  { id: 'hexstrike', name: 'HexStrike AI', domain: 'AI Red Teaming', desc: 'Autonomous Red Teaming & AI Offensive Security Suite', cmd: 'hexstrike', pkg: 'hexstrike-ai', type: 'system' },
  { id: 'garak', name: 'Garak Scanner', domain: 'AI Red Teaming', desc: 'LLM Vulnerability, Jailbreak & Hallucination Scanner', cmd: 'garak', pkg: '/opt/zothos-ai-env/bin/pip install garak || pip3 install --user garak', type: 'pip' },
  { id: 'pyrit', name: 'PyRIT Red Team', domain: 'AI Red Teaming', desc: 'Microsoft Python Risk Identification Toolkit for AI', cmd: 'pyrit', pkg: '/opt/zothos-ai-env/bin/pip install pyrit || pip3 install --user pyrit', type: 'pip' },
  { id: 'promptfoo', name: 'Promptfoo Eval', domain: 'AI Red Teaming', desc: 'LLM Prompt, Output & Security Evaluation Suite', cmd: 'promptfoo', pkg: 'mkdir -p ~/.local/bin && (npm install -g --prefix ~/.local promptfoo || sudo npm install -g promptfoo)', type: 'npm' },
  { id: 'inspect', name: 'Inspect AI', domain: 'AI Red Teaming', desc: 'UK AISI Framework for Large Language Model Evaluation', cmd: 'inspect', pkg: '/opt/zothos-ai-env/bin/pip install inspect-ai || pip3 install --user inspect-ai', type: 'pip' },

  // Generative Interfaces
  { id: 'open-webui', name: 'Open WebUI', domain: 'Interfaces', desc: 'Local ChatGPT-Style Rich Web Interface on Port 8080', cmd: 'open-webui', pkg: '/opt/zothos-ai-env/bin/pip install open-webui || pip3 install --user open-webui', type: 'pip' },
  { id: 'comfyui', name: 'ComfyUI Studio', domain: 'Interfaces', desc: 'Modular Node-Based Visual & Diffusion Generation Engine', cmd: 'comfyui', pkg: '/opt/zothos-ai-env/bin/pip install comfyui || pip3 install --user comfyui', type: 'pip' },
  { id: 'zoth-studio', name: 'Zoth Studio Pro', domain: 'Interfaces', desc: 'Sovereign 3D WebGL Alchemical Cockpit & Workspace', cmd: 'zoth-studio', pkg: 'zothos-core', type: 'system' },
];

const TOOL_BY_ID = new Map(AI_TOOLS_DATABASE.map(t => [t.id, t]));
// GUI tools detach headless; everything else opens in a titled terminal.
const GUI_CMDS = new Set(['zoth-studio', 'zoth-mcp-gui', 'comfyui', 'open-webui']);

// Display-only projection: install pipelines and launch commands never leave
// the main process, so a compromised renderer cannot read or reuse them.
function publicTool(t, installed, toolPath) {
  return { id: t.id, name: t.name, domain: t.domain, desc: t.desc, installed, path: toolPath };
}

function createWindow() {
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
    backgroundColor: '#04060c',
    frame: true,
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    fullscreenable: true,
    titleBarStyle: 'default',
    title: 'ZOTH AI STACK // NEURAL COMPUTE & AGENT HARNESS COCKPIT',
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

// ── Get AI Tools State IPC ────────────────────────────────────────────
ipcMain.on('get-ai-tools', (event) => {
  const total = AI_TOOLS_DATABASE.length;
  let checked = 0;
  const results = [];

  // Fixed argv (`which <catalog-cmd>`); catalog data only, never renderer input.
  AI_TOOLS_DATABASE.forEach(t => {
    execFile('/usr/bin/which', [t.cmd], (err, stdout) => {
      const toolPath = (!err && stdout || '').trim().split('\n')[0] || null;
      results.push(publicTool(t, !!toolPath, toolPath));
      checked++;
      if (checked === total) {
        event.reply('ai-tools-list', results);
      }
    });
  });
});

// ── Launch AI Tool IPC ────────────────────────────────────────────────
// Pinned to catalog ids. The old handler accepted any `[A-Za-z0-9._+-]{1,64}`
// binary name and shelled out to it — a compromised renderer could launch any
// system binary (reboot, pkill, …). Now: unknown id → rejected, no spawn.
ipcMain.on('launch-ai-tool', (event, id) => {
  const tool = (typeof id === 'string') ? TOOL_BY_ID.get(id) : undefined;
  if (!tool) {
    event.reply('launch-complete', { toolId: String(id), success: false });
    return;
  }
  try {
    let child;
    if (GUI_CMDS.has(tool.cmd)) {
      child = spawn(tool.cmd, [], { detached: true, stdio: 'ignore' });
    } else {
      child = spawn('konsole', ['--title', `${tool.cmd.toUpperCase()} AGENT`, '-e', tool.cmd],
        { detached: true, stdio: 'ignore' });
    }
    child.unref();
    event.reply('launch-complete', { toolId: tool.id, success: true });
  } catch (e) {
    event.reply('launch-complete', { toolId: tool.id, success: false });
  }
});

// ── Install AI Tool IPC ───────────────────────────────────────────────
ipcMain.on('install-ai-tool', (event, tool) => {
  // Use the main-process catalog entry, never an install command sent by the renderer.
  const known = TOOL_BY_ID.get(tool && tool.id);
  if (!known || !known.pkg) { event.reply('install-complete', { toolId: tool && tool.id, success: false }); return; }
  const inner = `${known.pkg}; echo ""; echo "[ Installer finished. Press Enter to close... ]"; read`;
  try {
    // No shell string: konsole argv + a single catalog-pinned bash -c script.
    const child = spawn('konsole',
      ['--title', `INSTALLING ${known.name.toUpperCase()}`, '-e', 'bash', '-c', inner],
      { detached: true, stdio: 'ignore' });
    child.unref();
    event.reply('install-complete', { toolId: known.id, success: true });
  } catch (e) {
    event.reply('install-complete', { toolId: known.id, success: false });
  }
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
