'use strict';
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const APP_DIR = path.dirname(__dirname);

const electronStub = {
  app: {
    commandLine: { appendSwitch(s) { (this.switches = this.switches || []).push(s); } },
    // Fire 'ready' immediately so createWindow() runs synchronously under test.
    on(ev, cb) { if (ev === 'ready' && typeof cb === 'function') cb(); },
  },
  BrowserWindow: FakeWindow,
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 100, height: 100 }, bounds: {} }) },
  shell: { openExternal() {} },
};

let createdPrefs = null;
function FakeWindow(opts) {
  createdPrefs = opts.webPreferences;
  this.webContents = { setWindowOpenHandler() {}, on() {} };
}
FakeWindow.prototype.loadFile = function () {};
FakeWindow.prototype.show = function () {};
FakeWindow.prototype.focus = function () {};
FakeWindow.prototype.on = function () {};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  return origLoad.call(this, request, parent, isMain);
};

require(path.join(APP_DIR, 'main.js'));
Module._load = origLoad;

(async () => {
// ── Renderer is unprivileged: no Node, isolated, web-secure ──────────
{
  assert.strictEqual(createdPrefs.nodeIntegration, false, 'nodeIntegration off');
  assert.strictEqual(createdPrefs.contextIsolation, true, 'contextIsolation on');
  assert.strictEqual(createdPrefs.webSecurity, true, 'webSecurity on');
  const switches = electronStub.app.commandLine.switches || [];
  assert.ok(!switches.includes('no-sandbox'), 'sandbox stays enabled');
  assert.ok(!switches.includes('disable-gpu-sandbox'), 'gpu sandbox stays enabled');
  console.log('ok main window locked down (no Node, isolated, sandboxed)');
}
})();
