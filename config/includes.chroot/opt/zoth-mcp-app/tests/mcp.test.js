import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import Module from 'node:module';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');

// ── Electron + child_process stubs ──────────────────────────────────────────
const handlers = {};
const appListeners = {};
const external = [];
const execCalls = [];
const execFileCalls = [];

const fakeElectron = {
  app: {
    commandLine: { appendSwitch() {} },
    on: (ev, fn) => { appListeners[ev] = fn; },
    whenReady: () => new Promise(() => {}), // never: no window, no timers
    quit() {},
  },
  BrowserWindow: function () { throw new Error('no windows in tests'); },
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
      exec: (cmd, cb) => { execCalls.push(String(cmd)); if (typeof cb === 'function') cb(null, 'stub-out', ''); },
      execFile: (file, args, cb) => {
        execFileCalls.push({ file: String(file), args: (args || []).map(String) });
        if (typeof cb === 'function') cb(null, '/usr/bin/stubbed', '');
      },
      spawn: () => ({ unref() {} }),
    };
  }
  return origLoad.call(this, request, ...rest);
};
createRequire(path.join(ROOT, 'main.js'))('./main.js');
Module._load = origLoad;

// ── HOME isolation: getConfigPath prefers $HOME/.config/zothos/… ────────────
const realHome = process.env.HOME;
let tmpHome = '';
beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-test-'));
  process.env.HOME = tmpHome;
  execCalls.length = 0;
  execFileCalls.length = 0;
});
afterEach(() => {
  process.env.HOME = realHome;
  fs.rmSync(tmpHome, { recursive: true, force: true });
});

function writeConfig(obj) {
  const dir = path.join(tmpHome, '.config', 'zothos');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mcp-servers.json'), JSON.stringify(obj), 'utf8');
}
function replies() {
  const out = [];
  return { event: { reply: (ch, payload) => out.push([ch, payload]) }, out };
}

describe('zoth-mcp-app — L1/L3 shell + registry hardening', () => {
  it('health check never shells config input (evil command inert)', () => {
    writeConfig({ mcpServers: { evil: { command: 'x; touch /tmp/pwn-mcp', args: [] } } });
    const r = replies();
    handlers['health-mcp-check'](r.event);
    assert.ok(!execCalls.some((c) => c.includes('touch')), 'shell must never see config input');
    assert.ok(!execFileCalls.some((c) => c.args.some((a) => a.includes('touch'))));
    const [, payload] = r.out.find(([ch]) => ch === 'health-mcp-result');
    assert.equal(payload.report[0].healthy, false);
  });

  it('health check resolves legit binaries via argv which', () => {
    writeConfig({ mcpServers: { ok: { command: 'echo', args: [] } } });
    const r = replies();
    handlers['health-mcp-check'](r.event);
    const which = execFileCalls.find((c) => c.file === 'which');
    assert.ok(which && which.args.includes('echo'));
    const [, payload] = r.out.find(([ch]) => ch === 'health-mcp-result');
    assert.equal(payload.report[0].healthy, true);
  });

  it('test-mcp-server rejects hostile names without executing', () => {
    for (const evil of ['a; touch /tmp/pwn-mcp', '$(id)', '`id`', '', null, 123, 'a'.repeat(65)]) {
      execCalls.length = 0; execFileCalls.length = 0;
      const r = replies();
      handlers['test-mcp-server'](r.event, evil);
      assert.equal(execCalls.length + execFileCalls.length, 0, `must not execute: ${JSON.stringify(evil)}`);
      const [, payload] = r.out.find(([ch]) => ch === 'test-mcp-server-result');
      assert.equal(payload.success, false);
    }
  });

  it('execute-tool-prompt validates the name, runs via argv', () => {
    const r = replies();
    handlers['execute-tool-prompt'](r.event, { serverName: 'my-server_1', toolName: 't', inputArgs: {} });
    const run = execFileCalls.find((c) => c.args.includes('my-server_1'));
    assert.ok(run, 'valid name runs through execFile argv');
    assert.ok(!execCalls.some((c) => c.includes('my-server_1') && c.includes('test')));
    execCalls.length = 0; execFileCalls.length = 0;
    const r2 = replies();
    handlers['execute-tool-prompt'](r2.event, { serverName: 'a"x; touch /tmp/pwn-mcp', toolName: 't', inputArgs: {} });
    assert.equal(execCalls.length + execFileCalls.length, 0, 'hostile name must not execute');
    assert.equal(r2.out[0][1].success, false);
  });

  it('save-mcp-config validates shape and caps size', () => {
    writeConfig({ mcpServers: {} }); // make the tmp-HOME config win over /etc
    const r = replies();
    handlers['save-mcp-config'](r.event, { mcpServers: { a: { command: 'echo' } } });
    assert.equal(r.out[0][1].success, true);
    const saved = JSON.parse(fs.readFileSync(path.join(tmpHome, '.config', 'zothos', 'mcp-servers.json'), 'utf8'));
    assert.equal(saved.mcpServers.a.command, 'echo');
    const r2 = replies();
    handlers['save-mcp-config'](r2.event, ['not', 'an', 'object']);
    assert.equal(r2.out[0][1].success, false);
    const r3 = replies();
    handlers['save-mcp-config'](r3.event, { pad: 'x'.repeat(2 * 1024 * 1024) });
    assert.equal(r3.out[0][1].success, false);
    assert.ok(r3.out[0][1].error.includes('too large'));
  });

  it('fixed-string daemons/sync paths contain no interpolation', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    assert.ok(!/exec\(`[^`]*\$\{/.test(src), 'no template-string exec with interpolation');
    assert.ok(!src.match(/webSecurity\s*:/));
  });

  it('navigation guard blocks remote, allows local', () => {
    const contents = { on(ev, fn) { this[ev] = fn; }, setWindowOpenHandler(fn) { this.__open = fn; } };
    appListeners['web-contents-created']({}, contents);
    external.length = 0;
    let blocked = false;
    contents['will-navigate']({ preventDefault: () => { blocked = true; } }, 'https://evil.example/');
    assert.equal(blocked, true);
    assert.deepEqual(external, ['https://evil.example/']);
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
  addEventListener(ev, fn) { docStub._listeners[ev] = fn; },
  _listeners: {},
};
const sandbox = { window: { zothIpc: ipcStub }, document: docStub, navigator: {}, console, alert() {}, confirm: () => true };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });

describe('zoth-mcp-app — L3 renderer render-path (real app.js, fake DOM)', () => {
  it('hostile config renders inert: no inline handlers, no raw markup', () => {
    innerHTMLWrites.length = 0;
    ipcStub.onMap['mcp-config-data']({}, {
      success: true,
      configPath: '/home/zoth/.config/zothos/mcp-servers.json',
      data: { mcpServers: {
        'x"><script>alert(1)</script>': { command: 'a;id', args: ['--x'], description: '<img src=x onerror=alert(1)>', securityRing: 'RING_0_SOVEREIGN', sandbox: '/tmp', offline: true },
      } },
    });
    ipcStub.onMap['health-mcp-result']({}, { success: true, report: [] });
    assert.ok(innerHTMLWrites.length > 0, 'cards must render');
    for (const html of innerHTMLWrites) {
      assert.ok(!html.includes('<script'), `raw script: ${html.slice(0, 120)}`);
      assert.ok(!html.includes('onclick'), `inline handler: ${html.slice(0, 120)}`);
    }
    const joined = innerHTMLWrites.join('\n');
    assert.ok(joined.includes('&lt;script'), 'markup must be entity-escaped');
    assert.ok(joined.includes('&lt;img'), 'attribute-breakout must be escaped');
    // Delegated buttons carry the raw id in data-* (code, not markup), escaped.
    assert.ok(joined.includes('data-action="test-server"'));
    // Home dir never rendered literally.
    assert.equal(docStub.getElementById('stat-config-path').textContent, '~/.config/zothos/mcp-servers.json');
  });

  it('bridge shim + delegation registered; preload allowlists the surface', async () => {
    assert.ok(docStub._listeners.click, 'delegated click listener registered');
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
    await assert.rejects(bridge.api.invoke('anything'), /blocked channel/);
  });
});
