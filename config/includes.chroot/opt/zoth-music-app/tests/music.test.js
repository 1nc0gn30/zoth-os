import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import Module from 'node:module';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');

// ── Electron stub: createWindow runs (needs screen + window mocks), no timers ──
const handlers = {};
const appListeners = {};
const external = [];

const fakeElectron = {
  app: {
    commandLine: { appendSwitch() {} },
    on: (ev, fn) => { appListeners[ev] = fn; },
    whenReady: () => Promise.resolve(),
    quit() {},
  },
  BrowserWindow: function () {
    return { loadFile() {}, on() {}, show() {}, getSize: () => [840, 580], setSize() {} };
  },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }) },
  ipcMain: { handle() {}, on: (ch, fn) => { handlers[ch] = fn; } },
  shell: { openExternal: (url) => { external.push(url); } },
  contextBridge: { exposeInMainWorld: (key, api) => { fakeElectron.__bridge = { key, api }; } },
  ipcRenderer: { send() {}, invoke: async () => null, on() {}, once() {} },
  __bridge: null,
};

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return fakeElectron;
  return origLoad.call(this, request, ...rest);
};
await createRequire(path.join(ROOT, 'main.js'))('./main.js');
Module._load = origLoad;

describe('zoth-music-app — L1/L3 main process', () => {
  it('get-tracks lists only audio files under the library dir', () => {
    const replies = [];
    handlers['get-tracks']({ reply: (ch, payload) => replies.push([ch, payload]) });
    assert.equal(replies.length, 1);
    const [ch, tracks] = replies[0];
    assert.equal(ch, 'tracks-list');
    assert.ok(tracks.length >= 1, 'library must not be empty');
    for (const t of tracks) {
      assert.match(t.filename, /\.(mp3|ogg|wav)$/);
      assert.ok(t.path.startsWith('/usr/share/zothos/audio/'), `path escapes library: ${t.path}`);
      assert.ok(!t.path.includes('..'));
    }
  });

  it('window runs hardened: no webSecurity, navigation guard intact', async () => {
    await new Promise((r) => setImmediate(r)); // let whenReady().then(createWindow) run
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    assert.ok(!src.match(/webSecurity\s*:/), 'webSecurity must never be set');
    assert.ok(src.includes('nodeIntegration: false'));
    const contents = { on(ev, fn) { this[ev] = fn; }, setWindowOpenHandler(fn) { this.__open = fn; } };
    appListeners['web-contents-created']({}, contents);
    external.length = 0;
    let blocked = false;
    contents['will-navigate']({ preventDefault: () => { blocked = true; } }, 'https://evil.example/');
    assert.equal(blocked, true);
    assert.deepEqual(external, ['https://evil.example/']);
  });

  it('preload exposes only get-tracks send + tracks-list receive', async () => {
    const preRequire = createRequire(path.join(ROOT, 'preload.js'));
    const load2 = Module._load;
    Module._load = function (request, ...rest) {
      if (request === 'electron') return fakeElectron;
      return load2.call(this, request, ...rest);
    };
    preRequire('./preload.js');
    Module._load = load2;
    assert.equal(fakeElectron.__bridge.key, 'zothIpc');
    await assert.rejects(fakeElectron.__bridge.api.invoke('x'), /blocked channel/);
  });
});

// ── Renderer render-path test: real app.js in a vm sandbox with a fake DOM ──
const allElements = [];
function makeElement(tag) {
  const el = {
    tag, children: [], style: {}, dataset: {},
    textContent: '', value: 0, hidden: false,
    _html: '', _listeners: {}, _attrs: {},
    set innerHTML(v) { innerHTMLWrites.push(String(v)); this._html = String(v); },
    get innerHTML() { return this._html; },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(ev, fn) { this._listeners[ev] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] ?? null; },
    closest() { return null; },
    getContext: () => new Proxy(function () {}, { get: () => () => {}, apply: () => {} }),
    play: () => Promise.resolve(),
    pause() {},
  };
  allElements.push(el);
  return el;
}
const innerHTMLWrites = [];
const ipcStub = { sends: [], onMap: {}, send(ch, ...a) { this.sends.push([ch, ...a]); }, on(ch, cb) { this.onMap[ch] = cb; }, once() {} };
const elsById = new Map();
const docStub = {
  body: makeElement('body'),
  getElementById: (id) => { if (!elsById.has(id)) elsById.set(id, makeElement('#' + id)); return elsById.get(id); },
  createElement: (t) => makeElement(t),
  querySelectorAll: () => [],
  addEventListener() {},
};
const sandbox = {
  window: { zothIpc: ipcStub, AudioContext: undefined, webkitAudioContext: undefined, devicePixelRatio: 1 },
  document: docStub,
  requestAnimationFrame() {},
  console,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });

describe('zoth-music-app — L3 renderer render-path (real app.js, fake DOM)', () => {
  it('hostile filenames render inert via delegation + escaping', () => {
    innerHTMLWrites.length = 0;
    ipcStub.onMap['tracks-list']({}, [
      { filename: 'x"><script>alert(1)</script>.mp3', title: 'x"><script>alert(1)</script>', path: '/usr/share/zothos/audio/x.mp3' },
      { filename: "a'b.mp3", title: "a'b", path: '/usr/share/zothos/audio/a.mp3' },
    ]);
    assert.ok(innerHTMLWrites.length > 0, 'rows must render');
    for (const html of innerHTMLWrites) {
      assert.ok(!html.includes('<script'), `raw script: ${html.slice(0, 120)}`);
      assert.ok(!html.includes('onclick'), `inline handler: ${html.slice(0, 120)}`);
    }
    const joined = innerHTMLWrites.join('\n');
    assert.ok(joined.includes('&lt;script'), 'markup must be entity-escaped');
    const rows = allElements.filter((e) => e.getAttribute('data-track-idx') !== null);
    assert.ok(rows.length >= 2, 'each rendered row carries its index');
    assert.ok(rows.every((r) => ['0', '1'].includes(r.getAttribute('data-track-idx'))));
    // Clicking resolves by data index, never by interpolated string.
    assert.ok(docStub.getElementById('track-list')._listeners.click, 'delegation registered');
  });
});
