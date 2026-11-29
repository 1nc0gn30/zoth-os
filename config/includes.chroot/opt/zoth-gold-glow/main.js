const { app, BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('disable-dev-shm-usage');
app.commandLine.appendSwitch('enable-transparent-visuals');

app.on('child-process-gone', (event, details) => {
  if (details.type === 'GPU') {
    console.log('[Zoth Glow] GPU process recovered in software compatibility mode');
  }
});

// ── Zoth Gold Aura — OS-layer magical gold glow that follows the cursor ─────
// Transparent, always-on-top, click-through overlay. The MAIN process polls
// the cursor (Wayland zoth-cursor-daemon HTTP 9989, xdotool fallback) over a
// fixed-argv execFile / loopback-only HTTP fetch and serves coordinates to
// the renderer over the allowlisted 'glow-cursor' IPC channel. The renderer
// has no Node, no direct network access, and window runs with webSecurity on.
// This window never steals input: it is click-through, so clicks fall
// through to the desktop.

let glowWindow = null;

let COLOR = (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(process.env.ZOTH_GLOW_COLOR || '')
  ? process.env.ZOTH_GLOW_COLOR : '#ffd700');   // default gold
let INTENSITY = Math.max(0, Math.min(100, parseInt(process.env.ZOTH_GLOW_INTENSITY || '70', 10) || 70));
let ENABLED = true;

function log(...a) { try { console.log('[zoth-gold-glow]', ...a); } catch (e) {} }

function createGlowWindow() {
  const disp = screen.getPrimaryDisplay();
  const { x, y, width, height } = disp.bounds;

  glowWindow = new BrowserWindow({
    x, y, width, height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    thickFrame: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  glowWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  glowWindow.setIgnoreMouseEvents(true);   // click-through (forward is macOS/Win only)
  // Push launch-time state (env color/intensity) so ZOTH_GLOW_* actually takes effect.
  glowWindow.webContents.on('did-finish-load', () => {
    if (glowWindow && !glowWindow.isDestroyed()) {
      glowWindow.webContents.send('aura-color', { color: COLOR });
      glowWindow.webContents.send('aura-intensity', { intensity: INTENSITY });
      glowWindow.webContents.send('aura-state', { enabled: ENABLED });
    }
  });
  glowWindow.loadFile(path.join(__dirname, 'index.html'));

  glowWindow.on('ready-to-show', () => { glowWindow.showInactive(); });
  glowWindow.on('closed', () => { glowWindow = null; });
}

// ── IPC: toggle / recolor from a launcher or keybind ───────────────────────
// Cursor position for the renderer (it has no child_process, no fetch).
// Fixed argv, no shell, no renderer-supplied input. Prefers the Wayland
// zoth-cursor-daemon on loopback-only HTTP; falls back to xdotool; else null.
const CURSOR_HTTP = {
  host: process.env.ZOTH_CURSOR_HOST || '127.0.0.1',
  port: parseInt(process.env.ZOTH_CURSOR_PORT || '9989', 10) || 9989,
  path: '/'
};
function cursorFromDaemon() {
  return new Promise((resolve) => {
    const req = require('http').get({ ...CURSOR_HTTP, timeout: 800 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; if (body.length > 512) req.destroy(); });
      res.on('end', () => {
        try {
          const d = JSON.parse(body);
          if (d && typeof d.x === 'number' && typeof d.y === 'number') return resolve({ x: d.x, y: d.y });
        } catch (e) {}
        resolve(null);
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}
function cursorFromXdotool() {
  return new Promise((resolve) => {
    require('child_process').execFile('xdotool', ['getmouselocation', '--shell'], { timeout: 1000 }, (err, stdout) => {
      if (err) return resolve(null);
      const r = {};
      String(stdout).trim().split('\n').forEach((l) => {
        const [k, val] = l.split('=');
        if (k && val) r[k.toLowerCase()] = parseInt(val, 10);
      });
      resolve((r.x != null && r.y != null && !isNaN(r.x) && !isNaN(r.y)) ? { x: r.x, y: r.y } : null);
    });
  });
}
ipcMain.handle('glow-cursor', async () => (await cursorFromDaemon()) || (await cursorFromXdotool()));
ipcMain.handle('glow-mouse-location', () => new Promise((resolve) => {
  require('child_process').execFile('xdotool', ['getmouselocation', '--shell'], { timeout: 1000 }, (err, stdout) => resolve(err ? '' : String(stdout)));
}));

ipcMain.on('glow-toggle', () => {
  ENABLED = !ENABLED;
  if (glowWindow && !glowWindow.isDestroyed()) glowWindow.webContents.send('aura-state', { enabled: ENABLED });
  log('toggled ->', ENABLED ? 'ON' : 'OFF');
});
ipcMain.on('glow-recolor', (_e, color) => {
  // Strict #rgb / #rrggbb validation: anything else falls back to gold so a
  // malformed sender can never inject into the renderer's gradient strings.
  COLOR = (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(color || '') ? color : '#ffd700');
  if (glowWindow && !glowWindow.isDestroyed()) glowWindow.webContents.send('aura-color', { color: COLOR });
  log('color ->', COLOR);
});

app.whenReady().then(() => {
  createGlowWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createGlowWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
// --- ZOTHOS navigation guard -------------------------------------------------
// Defense in depth (nodeIntegration is off, but a remote page must never load
// here regardless). Keep every window on local files; open web links externally.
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
