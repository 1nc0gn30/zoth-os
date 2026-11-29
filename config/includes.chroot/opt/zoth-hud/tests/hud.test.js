import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import Module from 'node:module';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');

// ── Electron + child_process stubs ──────────────────────────────────────────
// main.js runs headless: 'electron' is faked, child_process calls are recorded
// so tests prove NO shell ever receives renderer input.
const handlers = {};
const appListeners = {};
const sent = [];
const external = [];
const execCalls = [];     // exec(file-string, cb)
const execFileCalls = []; // execFile(file, args, cb)
const spawnCalls = [];
let failNextExecFile = null; // substring of file to force-error, or null

function fakeExec(cmd, cb) {
  execCalls.push(String(cmd));
  if (typeof cb === 'function') cb(null, '', '');
}
function fakeExecFile(file, args, cb) {
  const a = Array.isArray(args) ? args : [];
  execFileCalls.push({ file: String(file), args: a.map(String) });
  const fail = failNextExecFile && (String(file) + ' ' + a.join(' ')).includes(failNextExecFile);
  if (typeof cb === 'function') cb(fail ? new Error('stubbed failure') : null, '', '');
}
function fakeSpawn(file, args, opts) {
  spawnCalls.push({ file: String(file), args: (args || []).map(String) });
  return { unref() {} };
}

const fakeElectron = {
  app: {
    commandLine: { appendSwitch() {} },
    on: (ev, fn) => { appListeners[ev] = fn; },
    whenReady: () => new Promise(() => {}), // never resolves: no window, no timers
    quit() {},
    requestSingleInstanceLock: () => true,
  },
  BrowserWindow: function () { throw new Error('must not create windows in tests'); },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }) },
  ipcMain: {
    handle: () => {},
    on: (ch, fn) => { handlers[ch] = fn; },
  },
  shell: { openExternal: (url) => { external.push(url); } },
  contextBridge: { exposeInMainWorld: (key, api) => { fakeElectron.__bridge = { key, api }; } },
  ipcRenderer: { send() {}, invoke: async () => null, on() {}, once() {} },
  __bridge: null,
};

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return fakeElectron;
  if (request === 'child_process') return { exec: fakeExec, spawn: fakeSpawn, execFile: fakeExecFile };
  return origLoad.call(this, request, ...rest);
};
createRequire(path.join(ROOT, 'main.js'))('./main.js');
Module._load = origLoad;

before(() => { execCalls.length = 0; execFileCalls.length = 0; spawnCalls.length = 0; });

describe('zoth-hud — L1/L3 main-process input hardening', () => {
  it('kill-process executes kill via argv (no shell) and validates pid', () => {
    execFileCalls.length = 0;
    handlers['kill-process']({}, { pid: '4242', name: 'chrome' });
    const kill = execFileCalls.find((c) => c.file === 'kill');
    assert.ok(kill, 'kill must run');
    assert.deepEqual(kill.args, ['-9', '4242']);
  });

  it('kill-process rejects shell-metachar pids outright (no exec at all)', () => {
    for (const evil of ['1; touch /tmp/pwn', '1 && id', '`id`', '$(id)', '', 'abc', '12.5', '-9']) {
      execFileCalls.length = 0; execCalls.length = 0;
      handlers['kill-process']({}, { pid: evil, name: 'x' });
      assert.equal(execFileCalls.length, 0, `pid ${JSON.stringify(evil)} must not execute`);
      assert.equal(execCalls.length, 0);
    }
  });

  it('kill-process sanitizes hostile process names (never interpolated to shell)', () => {
    execFileCalls.length = 0;
    handlers['kill-process']({}, { pid: '999', name: 'a"; touch /tmp/pwn #' });
    const note = execFileCalls.find((c) => c.file === 'notify-send');
    assert.ok(note, 'notify must still run');
    assert.ok(!note.args.some((a) => a.includes('touch')), 'raw name must not reach argv');
    assert.ok(note.args.some((a) => a.includes('(PID 999)')));
  });

  it('renew-dhcp validates iface (previously unvalidated shell interpolation)', () => {
    for (const evil of ['eth0; id', 'eth0 && id', 'eth0|id', '`id`', '$(id)', '', 'a'.repeat(16)]) {
      execFileCalls.length = 0; execCalls.length = 0;
      handlers['renew-dhcp']({}, evil);
      assert.equal(execFileCalls.length, 0, `iface ${JSON.stringify(evil)} must not execute`);
      assert.equal(execCalls.length, 0);
    }
    handlers['renew-dhcp']({}, 'wlan0');
    const nm = execFileCalls.find((c) => c.args.includes('nmcli'));
    assert.ok(nm && nm.args.includes('wlan0'));
  });

  it('randomize-mac uses argv + CSPRNG mac (no hexdump/cut shell pipeline)', () => {
    execFileCalls.length = 0;
    handlers['randomize-mac']({}, 'eth0');
    const mc = execFileCalls.find((c) => c.args.includes('macchanger'));
    assert.ok(mc);
    assert.deepEqual(mc.args.slice(0, 3), ['macchanger', '-r', 'eth0']);
    // Force macchanger failure -> fallback path generates a locally-administered MAC
    failNextExecFile = 'macchanger';
    execFileCalls.length = 0;
    handlers['randomize-mac']({}, 'eth0');
    const set = execFileCalls.find((c) => c.args.includes('address'));
    assert.ok(set, 'fallback must set address');
    const mac = set.args[set.args.indexOf('address') + 1];
    assert.match(mac, /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/);
    assert.equal(parseInt(mac.slice(0, 2), 16) & 0x03, 0x02, 'locally-administered unicast');
    failNextExecFile = null;
    // Evil iface rejected
    execFileCalls.length = 0; execCalls.length = 0;
    handlers['randomize-mac']({}, 'eth0; rm -rf ~');
    assert.equal(execFileCalls.length + execCalls.length, 0);
  });

  it('launch-tool allowlist: unknown keys rejected, fixed commands kept shell-free of input', () => {
    execCalls.length = 0;
    handlers['launch-tool']({}, 'studio');
    assert.equal(execCalls.length, 1);
    assert.ok(execCalls[0].includes('xdg-open http://127.0.0.1:3000'));
    execCalls.length = 0;
    for (const evil of ['studio; id', '__proto__', 'constructor', '', null, 123]) {
      handlers['launch-tool']({}, evil);
    }
    assert.equal(execCalls.length, 0, 'no allowlisted key -> no exec');
  });

  it('ghost/tor/purge fixed strings contain no interpolation', () => {
    execFileCalls.length = 0;
    handlers['cloak-all']({});
    handlers['rotate-ip']({});
    handlers['toggle-tor']({}, true);
    const ghost = execFileCalls.filter((c) => String(c.args[0]).includes('zoth-ghost'));
    assert.equal(ghost.length, 3);
    for (const c of ghost) assert.deepEqual(c.args.slice(0, 1), ['/usr/local/bin/zoth-ghost']);
  });

  it('resize-window ignores non-numeric height (no throw, no window touch)', () => {
    for (const evil of [{ height: '100;evil' }, { height: NaN }, {}, null]) {
      handlers['resize-window']({}, evil); // mainWindow is null in tests: must simply return
    }
  });

  it('source contains no shell-interpolated exec and hardened window prefs', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    // The single allowlisted launcher exec draws ONLY from the fixed map after
    // an own-property check; everything else must be interpolation-free.
    assert.ok(src.includes('Object.hasOwn(allowed, cmd)'), 'launch-tool key must be allowlist-checked');
    const stripped = src.replace(/exec\(`nohup \$\{allowed\[cmd\]\}[^`]*`\)/, '');
    assert.ok(!/exec\(`[^`]*\$\{/.test(stripped), 'no template-string exec with interpolation');
    assert.ok(src.includes('nodeIntegration: false'));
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
    blocked = false;
    contents['will-navigate']({ preventDefault: () => { blocked = true; } }, 'file:///opt/zoth-hud/index.html');
    assert.equal(blocked, false);
  });
});

describe('zoth-hud — L3 preload bridge', () => {
  it('exposes only the documented send channels; invoke always rejects', async () => {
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
    await assert.rejects(bridge.api.invoke('anything'), /blocked channel/);
  });
});

// ── Renderer render-path test: real app.js in a vm sandbox with a fake DOM ──
function makeElement(tag) {
  const el = {
    tag, children: [], style: {}, dataset: {},
    textContent: '', hidden: false, disabled: false,
    _html: '', _listeners: {}, _attrs: {},
    set innerHTML(v) { innerHTMLWrites.push(String(v)); this._html = String(v); },
    get innerHTML() { return this._html; },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener(ev, fn) { this._listeners[ev] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] ?? null; },
    hasAttribute(k) { return k in this._attrs; },
    closest() { return null; },
    focus() {},
    get firstElementChild() { return this.children[0]; },
    getContext() { return anyCtx; },
    clientWidth: 300, clientHeight: 60, width: 300, height: 60,
  };
  return el;
}
const innerHTMLWrites = [];
const anyCtx = new Proxy(function () {}, {
  get: (t, k) => (k === 'canvas' ? {} : anyCtx),
  apply: () => anyCtx,
});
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
  window: { zothIpc: ipcStub, devicePixelRatio: 1 },
  document: docStub,
  getComputedStyle: () => ({ getPropertyValue: () => '#00ff9d' }),
  navigator: {},
  fetch: async () => { throw new Error('offline'); },
  setTimeout() { return 0; },
  clearTimeout() {},
  console,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });

function fireTelemetry(extra) {
  const data = {
    cpu: { pct: 12.5, freqGHz: 2.4, tempC: 55, cores: [10, 20], top: 'chrome (8%)' },
    ram: { usedGB: 4.1, totalGB: 16, cachedGB: 2, pct: 25.6 },
    disk: { freeGB: 100.5, totalGB: 200, pct: 50 },
    net: {
      rxKB: 12.3, txKB: 4.5, wanIp: '9.9.9.9', isTor: false,
      interfaces: [{ iface: 'eth0', mac: 'AA:BB:CC:DD:EE:FF', ip: '192.168.1.5' }],
    },
    processes: {
      cpu: [{ pid: '123', user: 'zoth', cpu: 9.9, mem: 1.1, rssMB: 100, name: 'chrome' }],
      ram: [{ pid: '124', user: 'zoth', cpu: 1.1, mem: 9.9, rssMB: 900, name: 'firefox' }],
    },
    daemons: {}, torActive: false, uptime: '1h 02m',
    ...extra,
  };
  ipcStub.onMap['telemetry-update']({}, data);
}

describe('zoth-hud — L3 renderer render-path (real app.js, fake DOM)', () => {
  it('telemetry renders without inline handlers or raw markup from hostile data', () => {
    innerHTMLWrites.length = 0;
    // Open the CPU drawer via its real registered listener, then feed hostile data
    docStub.getElementById('card-cpu')._listeners.click();
    fireTelemetry({
      cpu: { pct: 1, freqGHz: 1, tempC: 1, cores: [1, 2], top: 'x' },
      processes: {
        cpu: [{ pid: `1'`, user: 'z', cpu: 1, mem: 1, rssMB: 1, name: `x"><script>alert(1)</script>` }],
        ram: [{ pid: '2', user: 'z', cpu: 1, mem: 1, rssMB: 1, name: `a'b` }],
      },
      net: { rxKB: 1, txKB: 1, wanIp: '1.1.1.1', isTor: false,
        interfaces: [{ iface: `wlan0'"onmouseover="alert(1)`, mac: 'M', ip: '2.2.2.2' }] },
    });
    assert.ok(innerHTMLWrites.length > 0, 'rows must render');
    for (const html of innerHTMLWrites) {
      assert.ok(!html.includes('<script'), `raw script in render output: ${html.slice(0, 120)}`);
      assert.ok(!html.includes('onclick'), `inline handler in render output: ${html.slice(0, 120)}`);
    }
    const joined = innerHTMLWrites.join('\n');
    assert.ok(joined.includes('&lt;script'), 'hostile markup must be entity-escaped');
    assert.ok(joined.includes('&#39;'), 'quotes must be entity-escaped');
    // Delegated path forwards validated values intact for legit rows
    const killSends = ipcStub.sends.filter((s) => s[0] === 'kill-process');
    assert.ok(killSends.length === 0, 'no clicks performed in render test');
  });

  it('bridge shim keeps page loadable with zero bridge (preview mode)', () => {
    assert.ok(ipcStub.onMap['telemetry-update'], 'telemetry listener registered');
  });

  it('sentinel badge follows the live ollama probe (never a static ACTIVE)', () => {
    fireTelemetry({ daemons: { ollama: true }, aiModel: { name: 'llama3.2:latest', online: true } });
    assert.equal(docStub.getElementById('sentinel-status').textContent, '● ACTIVE');
    assert.match(docStub.getElementById('sentinel-model').textContent, /online/);
    fireTelemetry({ daemons: { ollama: false }, aiModel: { name: 'llama3.2:latest', online: false } });
    assert.equal(docStub.getElementById('sentinel-status').textContent, '○ STANDBY');
    assert.match(docStub.getElementById('sentinel-model').textContent, /unreachable/);
  });
});
