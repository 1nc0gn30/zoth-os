'use strict';
const assert = require('node:assert');
const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');

const APP_DIR = path.dirname(__dirname);

// ── Stubs ─────────────────────────────────────────────────────────────
const handlers = {};
const calls = { exec: [], spawn: [] };
const fakeEvent = { replies: [], reply(_ch, payload) { this.replies.push(payload); } };

// Fake /proc with a protected (obs) and an unprotected (sleep) pid.
const PROC = {
  100: { comm: 'obs\n', cmdline: 'obs\0' },
  101: { comm: 'sleep\n', cmdline: 'sleep 60\0' },
  102: { comm: 'zoth-cockpit\n', cmdline: 'electron /opt/zoth-cockpit-app\0' },
};
// fs is looked up by main.js at CALL time, so a post-require property patch
// would already be gone. Instead the loader hands main.js a Proxy up front,
// which main.js keeps for the life of the process.
const realFs = fs;
function fakeReadFileSync(p, enc) {
  const m = String(p).match(/^\/proc\/(\d+)\/(comm|cmdline)$/);
  if (m) {
    const rec = PROC[Number(m[1])];
    if (!rec) throw new Error('ENOENT');
    return m[2] === 'comm' ? rec.comm : rec.cmdline;
  }
  return realFs.readFileSync(p, enc);
}
const fsProxy = new Proxy(realFs, {
  get(target, prop, receiver) {
    if (prop === 'readFileSync') return fakeReadFileSync;
    const v = Reflect.get(target, prop, receiver);
    return typeof v === 'function' ? v.bind(target) : v;
  },
});

const electronStub = {
  app: { commandLine: { appendSwitch() {} }, on() {}, whenReady() { return { then() {} }; } },
  BrowserWindow: function () {},
  ipcMain: { handle(name, fn) { handlers[name] = fn; }, on(ch, fn) { handlers[ch] = fn; } },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 100, height: 100 } }) },
  shell: { openExternal() {} },
};
const childProcessStub = {
  exec: (cmd, ...rest) => { calls.exec.push(cmd); const cb = rest[rest.length - 1]; cb(null, '', ''); },
  execSync: () => '',
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  if (request === 'child_process') return childProcessStub;
  if (request === 'fs') return fsProxy;
  return origLoad.call(this, request, parent, isMain);
};

require(path.join(APP_DIR, 'main.js'));

let lr = null;
function reset() { fakeEvent.replies.length = 0; calls.exec.length = 0; calls.spawn.length = 0; }

(async () => {
// ── launch-tool: catalog-pinned, unknown rejected, zero spawn ────────
{
  reset();
  let lr = await handlers['launch-tool'](fakeEvent, { toolId: 'zoth-studio' });
  assert.strictEqual(calls.exec.length, 1);
  assert.ok(calls.exec[0].includes('/usr/local/bin/zoth-studio'));
  assert.strictEqual(lr.success, true);

  for (const bad of ['reboot', 'pkill', 'x";touch${IFS}/tmp/pwned;#']) {
    reset();
    lr = await handlers['launch-tool'](fakeEvent, { toolId: bad });
    assert.strictEqual(calls.exec.length, 0, `${bad} spawns nothing`);
    assert.strictEqual(lr.success, false);
  }
  console.log('ok launch-tool pinned, no fallback');
}

// ── kill-process: protected PIDs refused without exec ────────────────
{
  for (const pid of [0, 1, -5, 100, 102, 999999]) {
    reset();
    lr = await handlers['kill-process'](fakeEvent, { pid });
    assert.strictEqual(calls.exec.length, 0, `pid ${pid} never signaled`);
    assert.strictEqual(lr.success, false);
  }
  reset();
  lr = await handlers['kill-process'](fakeEvent, { pid: 101 });
  assert.strictEqual(calls.exec.length, 1, 'unprotected pid signaled once');
  assert.ok(calls.exec[0].includes('kill -15 101'), 'SIGTERM first');
  assert.strictEqual(lr.success, true);
  console.log('ok kill-process protection gate');
}

// ── dispatch-agent-prompt: shape validation ───────────────────────────
{
  reset();
  lr = await handlers['dispatch-agent-prompt'](fakeEvent, { agentId: 'x', prompt: 'x'.repeat(4001) });
  assert.strictEqual(lr.success, false, 'oversize prompt rejected');
  lr = await handlers['dispatch-agent-prompt'](fakeEvent, { agentId: '', prompt: 'hi' });
  assert.strictEqual(lr.success, false, 'empty agent rejected');
  console.log('ok dispatch-agent-prompt validation');
}

// ── switch-reality-mode: charset gate, fixed binary ──────────────────
{
  reset();
  lr = await handlers['switch-reality-mode'](fakeEvent, { mode: 'x;id' });
  assert.strictEqual(calls.exec.length, 0);
  assert.strictEqual(lr.success, false);
  console.log('ok switch-reality-mode gate');
}
})().catch((e) => { console.error(e); process.exit(1); });
