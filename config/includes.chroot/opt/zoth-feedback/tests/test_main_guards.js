'use strict';
const assert = require('node:assert');
const Module = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_DIR = path.dirname(__dirname);

// ── Stubs ─────────────────────────────────────────────────────────────
const handlers = {};
const calls = { execFile: [] };
const fakeEvent = {};

const electronStub = {
  app: { commandLine: { appendSwitch() {} }, on() {}, whenReady() { return { then() {} }; } },
  BrowserWindow: function () {
    this.webContents = { setWindowOpenHandler() {}, on() {} };
  },
  ipcMain: { handle(name, fn) { handlers[name] = fn; }, on(ch, fn) { handlers[ch] = fn; } },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 100, height: 100 } }) },
  shell: { openExternal() {} },
};
electronStub.BrowserWindow.prototype.loadFile = function () {};
electronStub.BrowserWindow.prototype.show = function () {};
electronStub.BrowserWindow.prototype.on = function () {};
const childProcessStub = {
  execFile: (file, args, opts, cb) => { calls.execFile.push({ file, args }); if (typeof cb === 'function') cb(null, '', ''); return { unref() {} }; },
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  if (request === 'child_process') return childProcessStub;
  return origLoad.call(this, request, parent, isMain);
};

require(path.join(APP_DIR, 'main.js'));
Module._load = origLoad;

function reset() { calls.execFile.length = 0; }

(async () => {
// ── fields capped, file written, no shell spawn without webhook ──────
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-home-'));
  process.env.HOME = home;
  reset();
  const big = 'x'.repeat(50000);
  const r = await handlers['send-feedback'](fakeEvent, {
    type: 'Bug Report', subject: 'S'.repeat(500), message: big, includeTelemetry: true,
  });
  assert.strictEqual(r.ok, true);
  const saved = JSON.parse(fs.readFileSync(r.file, 'utf8'));
  assert.ok(saved.subject.length <= 200, `subject capped, got ${saved.subject.length}`);
  assert.ok(saved.message.length <= 20000, `message capped, got ${saved.message.length}`);
  assert.strictEqual(saved.telemetry.os, 'ZothOS 1.0 (Debian 13)');
  assert.strictEqual(calls.execFile.length, 0, 'no relay without webhook file');

  // hostile payload shapes do not throw and do not pollute
  const r2 = await handlers['send-feedback'](fakeEvent, null);
  assert.strictEqual(r2.ok, true);
  const r3 = await handlers['send-feedback'](fakeEvent, 'junk');
  assert.strictEqual(r3.ok, true);
  console.log('ok feedback capped + spooled, no shell');
}

// ── webhook: https-only, argv exec, no shell string ───────────────────
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-home2-'));
  process.env.HOME = home;
  const hook = path.join(home, '.zoth', 'feedback_webhook');
  fs.mkdirSync(path.dirname(hook), { recursive: true });

  reset();
  fs.writeFileSync(hook, 'http://evil.example.com/hook\n');
  await handlers['send-feedback'](fakeEvent, { subject: 's', message: 'm' });
  assert.strictEqual(calls.execFile.length, 0, 'cleartext URL never relayed');

  reset();
  fs.writeFileSync(hook, 'https://relay.example.com/hook\n');
  await handlers['send-feedback'](fakeEvent, { subject: 's', message: 'm' });
  assert.strictEqual(calls.execFile.length, 1);
  const [file, args] = [calls.execFile[0].file, calls.execFile[0].args];
  assert.strictEqual(file, 'curl');
  assert.ok(args.includes('https://relay.example.com/hook'));
  assert.ok(!args.join(' ').includes(';'), 'no shell metachars in argv');
  assert.ok(!args.join(' ').includes('$('), 'no command substitution in argv');
  console.log('ok webhook https-only, no-shell argv');
}
})().catch((e) => { console.error(e); process.exit(1); });
