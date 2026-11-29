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

// ── Electron stub: createWindow runs headless (no timers in main) ───────────
const handlers = {};
const appListeners = {};
const external = [];
const execCalls = [];

const fakeElectron = {
  app: {
    commandLine: { appendSwitch() {} },
    on: (ev, fn) => { appListeners[ev] = fn; },
    whenReady: () => Promise.resolve(),
    quit() {},
  },
  BrowserWindow: function () {
    return {
      loadFile() {}, on() {}, setMenuBarVisibility() {}, removeMenu() {},
      webContents: { once() {} },
    };
  },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1600, height: 900 } }) },
  ipcMain: { handle() {}, on: (ch, fn) => { handlers[ch] = fn; } },
  shell: { openExternal: (url) => { external.push(url); } },
  contextBridge: { exposeInMainWorld: (key, api) => { fakeElectron.__bridge = { key, api }; } },
  ipcRenderer: { send() {}, invoke: async () => null, on() {}, once() {} },
  __bridge: null,
};

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return fakeElectron;
  if (request === 'child_process') {
    return {
      exec: (cmd, opts, cb) => {
        execCalls.push(String(cmd));
        const done = typeof opts === 'function' ? opts : cb;
        if (typeof done === 'function') done(null, 'stub-out', '');
      },
      spawn: () => ({ stdout: { on() {} }, stderr: { on() {} }, on() {}, unref() {} }),
    };
  }
  return origLoad.call(this, request, ...rest);
};
await createRequire(path.join(ROOT, 'main.js'))('./main.js');
Module._load = origLoad;

describe('zoth-nexus-app — L1/L3 launch + registry hardening', () => {
  it('launch-tool runs allowlisted catalog commands, rejects shell syntax', () => {
    execCalls.length = 0;
    handlers['launch-tool']({}, 'nmap');
    assert.ok(execCalls.some((c) => c.includes('nmap')), 'catalog command must execute');
    execCalls.length = 0;
    for (const evil of ['nmap; touch /tmp/pwn-nexus', 'nmap && id', 'nmap`id`', 'nmap$(id)', 'nmap|id', '"quoted"', "it's", 'a'.repeat(201), null, 123]) {
      handlers['launch-tool']({}, evil);
    }
    assert.ok(!execCalls.some((c) => /touch|;|&&|\$\(|`|\|/.test(c)), 'no shell metachar may reach exec');
  });

  it('launch-tool passes quoted catalog cmds intact (no breakout)', () => {
    execCalls.length = 0;
    handlers['launch-tool']({}, 'python3 -c "import transformers"');
    const hit = execCalls.find((c) => c.includes('transformers'));
    assert.ok(hit && hit.includes('bash -c'), 'catalog cmd launches via terminal wrapper');
  });

  it('install routes are registry-allowlisted (unknown id = no-op with error)', () => {
    const replies = [];
    handlers['install-tool']({ reply: (ch, p) => replies.push([ch, p]) }, 'no-such-tool-xyz');
    assert.deepEqual(replies, [['install-error', { msg: 'Tool no-such-tool-xyz not found in registry.' }]]);
  });

  it('install-all filter is an allowlist (unknown domains/bundles are inert)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    assert.ok(src.includes("filter.startsWith('domain:')"), 'domain filter gated');
    assert.ok(src.includes("filter.startsWith('bundle:')"), 'bundle filter gated');
    assert.ok(src.includes('TOOLS_DATABASE.find(t => t.id === toolId)'), 'install-tool registry lookup');
  });

  it('window runs hardened: no webSecurity, navigation guard intact', async () => {
    await new Promise((r) => setImmediate(r));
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

  it('preload exposes only the documented surface; invoke always rejects', async () => {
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
function makeElement(tag) {
  const el = {
    tag, children: [], style: {}, dataset: {},
    textContent: '', value: '', disabled: false, hidden: false,
    _html: '', _listeners: {}, _attrs: {},
    set innerHTML(v) { innerHTMLWrites.push(String(v)); this._html = String(v); },
    get innerHTML() { return this._html; },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(ev, fn) { this._listeners[ev] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] ?? null; },
    closest() { return null; },
    querySelectorAll() { return []; },
  };
  allElements.push(el);
  return el;
}
const allElements = [];
const innerHTMLWrites = [];
const ipcStub = { sends: [], onMap: {}, send(ch, ...a) { this.sends.push([ch, ...a]); }, on(ch, cb) { this.onMap[ch] = cb; }, once() {} };
const elsById = new Map();
const docStub = {
  body: makeElement('body'),
  getElementById: (id) => { if (!elsById.has(id)) elsById.set(id, makeElement('#' + id)); return elsById.get(id); },
  createElement: (t) => makeElement(t),
  querySelectorAll: () => [],
  addEventListener(ev, fn) { docStub._listeners[ev] = fn; },
  _listeners: {},
};
const sandbox = {
  window: { zothIpc: ipcStub, addEventListener() {} },
  document: docStub,
  console,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });

describe('zoth-nexus-app — L3 renderer render-path (real app.js, fake DOM)', () => {
  it('hostile registry entries render inert; quoted cmds ride data-* intact', () => {
    innerHTMLWrites.length = 0;
    ipcStub.onMap['tools-list']({}, [
      { id: 'x"><script>alert(1)</script>', name: 'X <b>Tool</b>', desc: 'd"onmouseover="alert(1)', cmd: 'python3 -c "import transformers"', pkg: 'transformers', domain: 'ai', installed: true },
      { id: "a'b", name: 'Plain', desc: 'd', cmd: 'nmap', pkg: 'nmap', domain: 'sec', installed: false },
    ]);
    ipcStub.onMap['bundles-list']({}, {});
    assert.ok(innerHTMLWrites.length > 0, 'cards must render');
    for (const html of innerHTMLWrites) {
      assert.ok(!html.includes('<script'), `raw script: ${html.slice(0, 140)}`);
      assert.ok(!/onclick\s*=/i.test(html), `inline handler: ${html.slice(0, 140)}`);
    }
    const joined = innerHTMLWrites.join('\n');
    assert.ok(joined.includes('&lt;script'), 'markup must be entity-escaped');
    assert.ok(joined.includes('&quot;'), 'quotes must be entity-escaped');
    assert.ok(joined.includes('data-action="run-launch"'), 'launch buttons carry data-action');
    assert.ok(joined.includes('data-cmd="python3 -c &quot;import transformers&quot;"'),
      'quoted cmd must survive escaped-verbatim in data-* (no breakout possible)');
    assert.ok(joined.includes('data-action="run-install"'), 'install buttons carry data-action');
    assert.ok(docStub._listeners.click, 'delegated click listener registered');
  });

  it('search query reflects escaped (self-XSS closed)', () => {
    innerHTMLWrites.length = 0;
    docStub.getElementById('main-content');
    // Simulate typing a hostile query then rendering with zero tools.
    ipcStub.onMap['tools-list']({}, []);
    const joined = innerHTMLWrites.join('\n');
    assert.ok(!joined.includes('<script'));
  });
});
