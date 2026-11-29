'use strict';
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const APP_DIR = path.dirname(__dirname);

// ── Stubs ─────────────────────────────────────────────────────────────
const handlers = {};
const calls = { spawn: [], execFile: [] };
const fakeEvent = { replies: [], reply(_ch, payload) { this.replies.push(payload); } };

const electronStub = {
  app: {
    commandLine: { appendSwitch() {} },
    on() {}, whenReady() { return { then() {} }; },
  },
  BrowserWindow: function () {},
  ipcMain: { on(ch, fn) { handlers[ch] = fn; } },
  screen: {},
  shell: { openExternal() {} },
};

let spawnImpl = () => ({ unref() {} });
let execImpl = (file, args, cb) => { calls.execFile.push({ file, args }); cb(new Error('no which'), ''); };
const childProcessStub = {
  spawn: (file, args, opts) => { calls.spawn.push({ file, args, opts }); return spawnImpl(); },
  execFile: (...a) => execImpl(...a),
};

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  if (request === 'child_process') return childProcessStub;
  return origLoad.call(this, request, parent, isMain);
};

require(path.join(APP_DIR, 'main.js'));
Module._load = origLoad;

function reset() { fakeEvent.replies = []; calls.spawn.length = 0; calls.execFile.length = 0; }

// ── launch-ai-tool: catalog allowlist, no shell ───────────────────────
{
  // Unknown / hostile binary names are rejected with zero spawn.
  for (const bad of ['reboot', 'rm', 'pkill', 'x"; touch /tmp/pwned; echo "']) {
    reset();
    handlers['launch-ai-tool'](fakeEvent, bad);
    assert.strictEqual(calls.spawn.length, 0, `${bad} spawns nothing`);
    const r = fakeEvent.replies[fakeEvent.replies.length - 1];
    assert.strictEqual(r.success, false);
  }

  // Catalog GUI tool: detached spawn, fixed argv, no shell string.
  reset();
  handlers['launch-ai-tool'](fakeEvent, 'zoth-studio');
  assert.strictEqual(calls.spawn.length, 1);
  assert.strictEqual(calls.spawn[0].file, 'zoth-studio');
  assert.deepStrictEqual(calls.spawn[0].args, []);
  assert.strictEqual(fakeEvent.replies[fakeEvent.replies.length - 1].success, true);

  // Catalog terminal tool: konsole argv, binary name pinned by catalog.
  reset();
  handlers['launch-ai-tool'](fakeEvent, 'opencode');
  assert.strictEqual(calls.spawn[0].file, 'konsole');
  assert.deepStrictEqual(calls.spawn[0].args, ['--title', 'OPENCODE AGENT', '-e', 'opencode']);
  console.log('ok launch-ai-tool allowlist + no-shell');
}

// ── install-ai-tool: catalog-pinned, renderer object ignored ─────────
{
  // Renderer-supplied pkg must NEVER be honored: unknown id rejected.
  reset();
  handlers['install-ai-tool'](fakeEvent, { id: 'evil', pkg: 'touch /tmp/pwned' });
  assert.strictEqual(calls.spawn.length, 0);
  assert.strictEqual(fakeEvent.replies[fakeEvent.replies.length - 1].success, false);

  // Known id with a hostile smuggled pkg: catalog entry wins.
  reset();
  handlers['install-ai-tool'](fakeEvent, { id: 'garak', pkg: 'touch /tmp/pwned', name: 'X' });
  assert.strictEqual(calls.spawn.length, 1);
  assert.strictEqual(calls.spawn[0].file, 'konsole');
  const argv = calls.spawn[0].args;
  assert.ok(!argv.join(' ').includes('touch /tmp/pwned'), 'smuggled pkg ignored');
  assert.ok(argv.includes('bash') && argv.includes('-c'), 'single catalog bash -c');
  console.log('ok install-ai-tool catalog-pinned');
}

// ── get-ai-tools: which via fixed argv, display-only projection ─────
{
  execImpl = (file, args, cb) => {
    calls.execFile.push({ file, args });
    // Pretend only hermes + ollama are installed.
    const bin = args[0];
    if (bin === 'hermes' || bin === 'ollama') cb(null, `/usr/local/bin/${bin}\n`);
    else cb(new Error('not found'), '');
  };
  reset();
  handlers['get-ai-tools'](fakeEvent);
  const wait = () => new Promise((res, rej) => {
    const t = setInterval(() => {
      const s = fakeEvent.replies.find((p) => Array.isArray(p));
      if (s) { clearInterval(t); res(s); }
    }, 20);
    setTimeout(() => { clearInterval(t); rej(new Error('no ai-tools-list')); }, 3000);
  });
  wait().then((tools) => {
    assert.strictEqual(calls.execFile.filter((c) => c.file !== '/usr/bin/which').length, 0,
      'every probe uses /usr/bin/which');
    assert.strictEqual(calls.execFile.length, tools.length, 'one probe per catalog entry');
    assert.ok(!tools.some((t) => 'pkg' in t || 'cmd' in t), 'no pipelines/cmds leak to renderer');
    const byId = Object.fromEntries(tools.map((t) => [t.id, t]));
    assert.strictEqual(byId.hermes.installed, true);
    assert.strictEqual(byId.hermes.path, '/usr/local/bin/hermes');
    assert.strictEqual(byId.garak.installed, false);
    console.log('ok get-ai-tools which-probe + projection');
  }).catch((e) => { console.error(e); process.exit(1); });
}
