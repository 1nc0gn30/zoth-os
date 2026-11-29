'use strict';
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const APP_DIR = path.dirname(__dirname);

// ── Stubs ─────────────────────────────────────────────────────────────
const handlers = {};
const calls = { exec: [] };
const replies = [];
const fakeEvent = { reply(_ch, payload) { replies.push(payload); } };

const electronStub = {
  app: { commandLine: { appendSwitch() {} }, on() {}, whenReady() { return { then() {} }; } },
  BrowserWindow: function () {},
  ipcMain: { handle(name, fn) { handlers[name] = fn; }, on(ch, fn) { handlers[ch] = fn; } },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 100, height: 100 } }), getCursorScreenPoint: () => ({ x: 1, y: 2 }) },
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
  return origLoad.call(this, request, parent, isMain);
};

require(path.join(APP_DIR, 'main.js'));
Module._load = origLoad;

function reset() { calls.exec.length = 0; replies.length = 0; }

(async () => {
// ── launch-app: catalog-pinned, unknown rejected, zero spawn ─────────
{
  reset();
  await handlers['launch-app'](fakeEvent, 'studio');
  assert.strictEqual(calls.exec.length, 1);
  assert.ok(calls.exec[0].includes('nohup zoth-studio'));

  for (const bad of ['reboot', 'pkill', 'x";id;#']) {
    reset();
    await handlers['launch-app'](fakeEvent, bad);
    assert.strictEqual(calls.exec.length, 0, `${bad} spawns nothing`);
  }
  console.log('ok launch-app pinned, no fallback');
}

// ── move/save/prompt validation ───────────────────────────────────────
{
  reset();
  await handlers['move-pet-window'](fakeEvent, { deltaX: 'NaN', deltaY: 10 });
  assert.strictEqual(replies.length, 0, 'NaN move ignored silently');

  reset();
  await handlers['save-pet-config'](fakeEvent, JSON.parse('{"__proto__":{"x":1},"petId":"eye"}'));
  assert.strictEqual({}.x, undefined, 'no prototype pollution');

  reset();
  await handlers['query-pet-ai'](fakeEvent, { prompt: 'x'.repeat(4001) });
  assert.strictEqual(replies[replies.length - 1].success, false);
  console.log('ok input validation gates');
}

// ── run-spell allowlist intact ────────────────────────────────────────
{
  reset();
  await handlers['run-spell'](fakeEvent, 'rm -rf /');
  assert.strictEqual(calls.exec.length, 0);
  assert.strictEqual(replies[replies.length - 1].success, false);
  reset();
  await handlers['run-spell'](fakeEvent, 'konsole');
  assert.strictEqual(calls.exec.length, 1);
  console.log('ok spell allowlist intact');
}
})().catch((e) => { console.error(e); process.exit(1); });
