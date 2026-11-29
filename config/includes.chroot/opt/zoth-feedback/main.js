const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

// Linux & VM GPU Safeguards (Chromium sandbox stays enabled; only shm/display compat flags)
app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('enable-transparent-visuals');

app.on('child-process-gone', (event, details) => {
  if (details.type === 'GPU') {
    console.log('[Zoth Feedback] GPU process recovered in software compatibility mode');
  }
});

let mainWindow = null;

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const workArea = primaryDisplay.workAreaSize || primaryDisplay.bounds;
  const targetWidth = Math.min(900, Math.floor(workArea.width * 0.85));
  const targetHeight = Math.min(680, Math.floor(workArea.height * 0.85));

  mainWindow = new BrowserWindow({
    width: targetWidth,
    height: targetHeight,
    minWidth: 500,
    minHeight: 400,
    center: true,
    frame: true,
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: true,
    closable: true,
    fullscreenable: true,
    title: 'ZOTHOS // ANONYMOUS SOVEREIGN FEEDBACK',
    backgroundColor: '#05070a',
    show: true,
    autoHideMenuBar: true,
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
  mainWindow.show();
  mainWindow.focus();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC handler to save and relay anonymous feedback
// Field caps: free-text from the renderer is bounded before it is stored.
const MAX_SUBJECT_CHARS = 200;
const MAX_MESSAGE_CHARS = 20000;
const MAX_TYPE_CHARS = 64;
function _clampText(value, fallback, max) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}
ipcMain.handle('send-feedback', async (event, payload) => {
  const homeDir = os.homedir();
  const feedbackDir = path.join(homeDir, '.zoth', 'feedback');

  try {
    const body = (payload && typeof payload === 'object') ? payload : {};
    const record = {
      timestamp: new Date().toISOString(),
      type: _clampText(body.type, 'General', MAX_TYPE_CHARS),
      subject: _clampText(body.subject, 'No Subject', MAX_SUBJECT_CHARS),
      message: _clampText(body.message, '', MAX_MESSAGE_CHARS),
      telemetry: body.includeTelemetry ? {
        os: 'ZothOS 1.0 (Debian 13)',
        kernel: os.release(),
        arch: os.arch(),
        cpuCores: os.cpus().length,
        totalRamGb: Math.round(os.totalmem() / 1024 / 1024 / 1024 * 10) / 10
      } : null
    };

    fs.mkdirSync(feedbackDir, { recursive: true });
    const filename = `feedback_${Date.now()}.json`;
    const filepath = path.join(feedbackDir, filename);

    fs.writeFileSync(filepath, JSON.stringify(record, null, 2));

    // Optional relay: the endpoint file holds one URL. Only HTTPS is
    // honored (the UI promises encrypted channels), validated as a URL, and
    // handed to curl as argv — no shell string anywhere on this path.
    const webhookFile = path.join(homeDir, '.zoth', 'feedback_webhook');
    if (fs.existsSync(webhookFile)) {
      const rawUrl = fs.readFileSync(webhookFile, 'utf8').trim().split(/\s/)[0] || '';
      let okUrl = '';
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol === 'https:') okUrl = parsed.toString();
      } catch (e) { /* fall through: no relay */ }
      if (okUrl) {
        const child = execFile('curl', ['-s', '-X', 'POST',
          '-H', 'Content-Type: application/json',
          '-d', JSON.stringify(record), okUrl,
          '-o', '/dev/null'],
          { timeout: 15000 }, () => {});
        if (child && typeof child.unref === 'function') child.unref();
      }
    }

    return { ok: true, file: filepath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

app.on('ready', createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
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
