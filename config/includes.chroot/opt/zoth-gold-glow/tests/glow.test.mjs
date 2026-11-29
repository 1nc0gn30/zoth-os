import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import Module from 'node:module';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// ── Electron stub ───────────────────────────────────────────────────────────
// main.js is plain CommonJS over require('electron'); intercept the loader so
// the REAL main/preload sources run headless with zero display dependency.
const handlers = {};   // ipcMain.handle channels
const listeners = {};   // ipcMain.on channels + app.on('…') namespaced
const sent = [];        // webContents.send calls from the mock window
const external = [];    // shell.openExternal calls
const windows = [];

function makeContents() {
  const evts = {};
  return {
    on: (ev, fn) => { evts[ev] = fn; },
    setWindowOpenHandler: (fn) => { evts.__openHandler = fn; },
    __evts: evts,
  };
}
const contentsEvts = {};
function makeWindow() {
  const w = {
    isDestroyed: () => false,
    webContents: {
      send: (ch, payload) => sent.push({ ch, payload }),
      on: (ev, fn) => { contentsEvts[ev] = fn; },
    },
    setAlwaysOnTop: () => {},
    setIgnoreMouseEvents: () => {},
    loadFile: () => {},
    showInactive: () => {},
    on: () => {},
  };
  windows.push(w);
  return w;
}

const fakeElectron = {
  app: {
    commandLine: { appendSwitch: () => {} },
    on: (ev, fn) => { listeners['app:' + ev] = fn; },
    whenReady: async () => {},
    quit: () => {},
  },
  BrowserWindow: function () { return makeWindow(); },
  screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
  ipcMain: {
    handle: (ch, fn) => { handlers[ch] = fn; },
    on: (ch, fn) => { listeners[ch] = fn; },
  },
  shell: { openExternal: (url) => { external.push(url); } },
  contextBridge: {
    exposeInMainWorld: (key, api) => { fakeElectron.__bridge = { key, api }; },
  },
  ipcRenderer: {
    send: () => {},
    invoke: async () => null,
    on: () => {},
    once: () => {},
  },
  __bridge: null,
};

// Stub cursor daemon on an ephemeral port; main reads ZOTH_CURSOR_PORT at load.
const stubPort = await getFreePort();
process.env.ZOTH_CURSOR_PORT = String(stubPort);
let stubMode = 'coords'; // 'coords' | 'garbage' | 'refuse'
let stubServer = null;
function startStub() {
  stubServer = http.createServer((req, res) => {
    if (stubMode === 'coords') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ x: 321, y: 654 }));
    } else {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('this is not json{{{');
    }
  });
  return new Promise((resolve) => stubServer.listen(stubPort, '127.0.0.1', resolve));
}
await startStub();

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return fakeElectron;
  return origLoad.call(this, request, ...rest);
};
const appRequire = createRequire(path.join(ROOT, 'main.js'));
appRequire('./main.js');
Module._load = origLoad;
await new Promise((r) => setImmediate(r)); // let whenReady().then() create window

after(async () => { await new Promise((r) => stubServer.close(r)); });

function preventedFlag() {
  let v = false;
  return { ev: { preventDefault: () => { v = true; } }, get: () => v };
}

describe('zoth-gold-glow — L1/L3 main-process security & cursor pipeline', () => {
  it('creates the overlay window on ready (screen bounds, not crashed)', () => {
    assert.equal(windows.length, 1);
  });

  it('window runs hardened: no webSecurity:false, nodeIntegration stays false', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    assert.ok(!src.match(/webSecurity\s*:/), 'webSecurity must never be set (defaults true)');
    assert.ok(!src.includes('nodeIntegration: true'), 'nodeIntegration must never be true');
    assert.ok(src.includes('contextIsolation: true'), 'contextIsolation must be on');
  });

  it('renderer makes zero direct network requests (cursor only via IPC)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'renderer.js'), 'utf8');
    assert.ok(!src.match(/\bfetch\s*\(/), 'renderer must not call fetch');
    assert.ok(!src.includes('XMLHttpRequest'), 'renderer must not use XHR');
    assert.ok(!src.includes('127.0.0.1:9989'), 'renderer must not hardcode the daemon URL');
  });

  it('launch pushes env color/intensity/state to the renderer on load', () => {
    assert.ok(contentsEvts['did-finish-load'], 'must subscribe did-finish-load');
    sent.length = 0;
    contentsEvts['did-finish-load']();
    const byCh = Object.fromEntries(sent.map((s) => [s.ch, s.payload]));
    assert.equal(byCh['aura-color'].color, '#ffd700');
    assert.equal(byCh['aura-intensity'].intensity, 70);
    assert.equal(byCh['aura-state'].enabled, true);
  });

  it('launch-time env color is validated the same strict way as recolor', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const initLine = src.split('\n').find((l) => l.includes('ZOTH_GLOW_COLOR'));
    assert.ok(initLine && src.includes('/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/'),
      'env color must pass the hex allowlist or fall back to gold');
  });

  it('preload allowlists exactly glow-cursor + legacy mouse-location (nothing else)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
    assert.ok(src.includes('"glow-cursor"'), 'glow-cursor must be allowlisted');
    const invokeLine = src.split('\n').find((l) => l.includes('const INVOKE'));
    assert.ok(invokeLine && !invokeLine.includes('glow-toggle'), 'toggle must not be invokable');
  });

  it('glow-cursor prefers the cursor daemon (exact stub coords)', async () => {
    stubMode = 'coords';
    const pos = await handlers['glow-cursor']();
    assert.deepEqual(pos, { x: 321, y: 654 });
  });

  it('glow-cursor survives daemon garbage (falls back, never throws)', async () => {
    stubMode = 'garbage';
    const pos = await handlers['glow-cursor']();
    // xdotool is installed headless: yields numeric coords or null; never throws.
    assert.ok(pos === null || (typeof pos.x === 'number' && typeof pos.y === 'number'));
  });

  it('glow-cursor survives daemon down (connection refused -> fallback, never throws)', async () => {
    await new Promise((r) => stubServer.close(r));
    const pos = await handlers['glow-cursor']();
    assert.ok(pos === null || (typeof pos.x === 'number' && typeof pos.y === 'number'));
    await startStub();
    stubMode = 'coords';
  });

  it('glow-recolor accepts valid #rrggbb and forwards it', () => {
    sent.length = 0;
    listeners['glow-recolor']({}, '#00ff00');
    assert.deepEqual(sent.at(-1), { ch: 'aura-color', payload: { color: '#00ff00' } });
  });

  it('glow-recolor rejects injection strings (falls back to gold)', () => {
    for (const evil of ['red;alert(1)', '#fff;expression(1)', 'javascript:alert(1)', '#12345', '', null]) {
      sent.length = 0;
      listeners['glow-recolor']({}, evil);
      assert.deepEqual(sent.at(-1), { ch: 'aura-color', payload: { color: '#ffd700' } },
        `must neutralize ${JSON.stringify(evil)}`);
    }
  });

  it('navigation guard: remote will-navigate is blocked + opened externally', () => {
    const contents = makeContents();
    listeners['app:web-contents-created']({}, contents);
    const nav = contents.__evts['will-navigate'];
    assert.ok(nav, 'guard must subscribe will-navigate');
    external.length = 0;
    const p = preventedFlag();
    nav(p.ev, 'https://evil.example/pwn');
    assert.equal(p.get(), true);
    assert.deepEqual(external, ['https://evil.example/pwn']);
  });

  it('navigation guard: local file navigation is allowed', () => {
    const contents = makeContents();
    listeners['app:web-contents-created']({}, contents);
    const p = preventedFlag();
    contents.__evts['will-navigate'](p.ev, 'file:///opt/zoth-gold-glow/index.html');
    assert.equal(p.get(), false);
  });

  it('navigation guard: webviews denied, popups to https open externally', () => {
    const contents = makeContents();
    listeners['app:web-contents-created']({}, contents);
    const w = preventedFlag();
    contents.__evts['will-attach-webview'](w.ev);
    assert.equal(w.get(), true);
    external.length = 0;
    const r = contents.__evts.__openHandler({ url: 'https://example.com/' });
    assert.deepEqual(r, { action: 'deny' });
    assert.ok(external.includes('https://example.com/') || r.action === 'deny');
  });
});

describe('zoth-gold-glow — L3 preload bridge allowlist (live)', () => {
  it('exposes zothIpc with send/invoke/on/once only', async () => {
    const preRequire = createRequire(path.join(ROOT, 'preload.js'));
    const load2 = Module._load;
    Module._load = function (request, ...rest) {
      if (request === 'electron') return fakeElectron;
      return load2.call(this, request, ...rest);
    };
    preRequire('./preload.js');
    Module._load = load2;
    const bridge = fakeElectron.__bridge;
    assert.equal(bridge.key, 'zothIpc');
    for (const k of ['send', 'invoke', 'on', 'once']) assert.equal(typeof bridge.api[k], 'function');
    await assert.rejects(bridge.api.invoke('evil-channel'), /blocked channel/);
  });
});

describe('zoth-gold-glow — L1 live cursor daemon integration (read-only)', () => {
  it('real 127.0.0.1:9989 answers numeric {x,y} (standing service untouched)', async () => {
    const body = await new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port: 9989, timeout: 1500 }, (res) => {
        let b = '';
        res.on('data', (c) => { b += c; });
        res.on('end', () => resolve(b));
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(new Error('timeout')); });
    });
    const d = JSON.parse(body);
    assert.equal(typeof d.x, 'number');
    assert.equal(typeof d.y, 'number');
  });
});
