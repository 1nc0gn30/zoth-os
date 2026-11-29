'use strict';
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const APP_DIR = path.dirname(__dirname);

// ── Stubs ─────────────────────────────────────────────────────────────
const handlers = {};
const calls = { exec: [], httpsGet: 0 };
const replies = [];
const fakeEvent = { reply(_ch, payload) { replies.push(payload); } };

const electronStub = {
  app: { commandLine: { appendSwitch() {} }, on() {}, whenReady() { return { then() {} }; } },
  BrowserWindow: function () {
    this.on = () => {}; this.loadFile = () => {};
  },
  ipcMain: { handle(name, fn) { handlers[name] = fn; }, on(ch, fn) { handlers[ch] = fn; } },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 100, height: 100 } }) },
  shell: { openExternal() {} },
};
// https.get stub: immediately errors so the offline fallback path runs.
const httpsStub = {
  get(url, opts, cb) {
    const handlers = { error: [] };
    calls.httpsGet++;
    setImmediate(() => handlers.error.forEach((f) => f(new Error('offline'))));
    return { on(ev, fn) { handlers[ev] = handlers[ev] || []; handlers[ev].push(fn); return this; } };
  },
};
const childProcessStub = {
  exec: (cmd, ...rest) => { calls.exec.push(cmd); const cb = rest[rest.length - 1]; if (typeof cb === 'function') cb(null, 'out', ''); },
  execSync: () => '',
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  if (request === 'child_process') return childProcessStub;
  if (request === 'https') return httpsStub;
  return origLoad.call(this, request, parent, isMain);
};

require(path.join(APP_DIR, 'main.js'));
Module._load = origLoad;

function reset() { calls.exec.length = 0; replies.length = 0; calls.httpsGet = 0; }

(async () => {
// ── spoof-mac: charset gate + no-exec on hostile names ───────────────
{
  for (const bad of ['eth0;id', 'x$(reboot)', '..', 'a'.repeat(16), 123, null]) {
    reset();
    await handlers['ghost-spoof-mac'](fakeEvent, bad);
    assert.strictEqual(calls.exec.length, 0, `iface ${JSON.stringify(bad)} must not execute`);
  }
  reset();
  await handlers['ghost-spoof-mac'](fakeEvent, 'wlan0');
  assert.strictEqual(calls.exec.length, 1);
  assert.ok(calls.exec[0].includes('macchanger -r wlan0'), calls.exec[0]);
  console.log('ok spoof-mac gate');
}

// ── fixed-string actions take no renderer input ───────────────────────
{
  const expected = {
    'ghost-start': 'sudo /usr/local/bin/zoth-ghost start',
    'ghost-stop': 'sudo /usr/local/bin/zoth-ghost stop',
    'ghost-change-circuit': 'sudo /usr/local/bin/zoth-ghost change || sudo anonsurf change',
  };
  for (const [ch, cmd] of Object.entries(expected)) {
    reset();
    await handlers[ch](fakeEvent);
    assert.strictEqual(calls.exec.length, 1, ch);
    assert.strictEqual(calls.exec[0], cmd, ch);
  }
  reset();
  await handlers['ghost-panic-scrub'](fakeEvent);
  assert.strictEqual(calls.exec.length, 1);
  assert.ok(calls.exec[0].startsWith('sync; echo 3 | sudo tee /proc/sys/vm/drop_caches;'));
  console.log('ok fixed-command actions');
}

// ── send-feedback-free actions use fixed commands only ───────────────
{
  reset();
  await handlers['get-privacy-state'](fakeEvent);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(replies.length >= 1, 'privacy-state-update arrived via offline fallback');
  const last = replies[replies.length - 1];
  assert.ok(Array.isArray(last.ifaces));
  console.log('ok privacy-state offline path');
}
})().catch((e) => { console.error(e); process.exit(1); });
