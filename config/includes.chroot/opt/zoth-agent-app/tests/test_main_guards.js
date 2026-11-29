// Behavioral guard tests for zoth-agent-app main.js.
// Stubs `electron` + `child_process` via the module loader so NO real shell,
// process, or window is ever touched. Run: node tests/test_main_guards.js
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
let execImpl = (file, args, cb) => { calls.execFile.push({ file, args }); cb(null, ''); };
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

function lastReply() { return fakeEvent.replies[fakeEvent.replies.length - 1]; }
function reset() { fakeEvent.replies = []; calls.spawn.length = 0; calls.execFile.length = 0; }

// ── trigger-agent: allowlist + no shell ───────────────────────────────
{
  reset();
  handlers['trigger-agent'](fakeEvent, { agentId: 'sentinel', action: 'start' });
  assert.strictEqual(calls.spawn.length, 1, 'sentinel start spawns once');
  assert.strictEqual(calls.spawn[0].file, '/usr/local/bin/zoth-sentinel');
  assert.deepStrictEqual(calls.spawn[0].args, []);
  assert.strictEqual(lastReply().status, 'started');

  // Injection: crafted id must be rejected, never reach spawn/execFile.
  reset();
  handlers['trigger-agent'](fakeEvent, { agentId: 'x"; touch /tmp/pwned; echo "', action: 'start' });
  assert.strictEqual(calls.spawn.length, 0, 'injection id spawns nothing');
  assert.strictEqual(lastReply().status, 'rejected');

  reset();
  handlers['trigger-agent'](fakeEvent, { agentId: '$(reboot)', action: 'stop' });
  assert.strictEqual(calls.execFile.length, 0, 'injection id kills nothing');
  assert.strictEqual(lastReply().status, 'rejected');

  // Sentinel stop uses exact-name pkill, no shell, no -f pattern.
  reset();
  handlers['trigger-agent'](fakeEvent, { agentId: 'sentinel', action: 'stop' });
  assert.strictEqual(calls.execFile.length, 1);
  assert.deepStrictEqual(calls.execFile[0].args, ['-x', 'zoth-sentinel']);
  assert.ok(!calls.execFile[0].args.includes('-f'), 'never pkill -f');
  assert.strictEqual(lastReply().status, 'stopped');

  // Konsole-hosted agents: no pattern kill — manual-close, zero execFile.
  for (const id of ['hermes', 'codex', 'claudecode', 'opencode']) {
    reset();
    handlers['trigger-agent'](fakeEvent, { agentId: id, action: 'stop' });
    assert.strictEqual(calls.execFile.length, 0, `${id} stop must not kill`);
    assert.strictEqual(lastReply().status, 'manual-close');
  }

  // Konsole starts use fixed argv (no shell string).
  reset();
  handlers['trigger-agent'](fakeEvent, { agentId: 'hermes', action: 'start' });
  assert.strictEqual(calls.spawn[0].file, 'konsole');
  assert.deepStrictEqual(calls.spawn[0].args, ['-e', 'hermes']);

  // Unknown action rejected.
  reset();
  handlers['trigger-agent'](fakeEvent, { agentId: 'sentinel', action: 'restart' });
  assert.strictEqual(lastReply().status, 'rejected');
  console.log('ok trigger-agent allowlist + no-shell');
}

// ── prompt-agent: validation ──────────────────────────────────────────
{
  const okHandler = handlers['prompt-agent'];
  // Stub http.request? main.js uses real `http` — validate rejection paths only
  // (accept path would hit 127.0.0.1:11434; offline error path replies async).
  reset();
  okHandler(fakeEvent, { agentId: 'nope', prompt: 'hi', model: 'x' });
  assert.strictEqual(lastReply().success, false);

  reset();
  okHandler(fakeEvent, { agentId: 'sentinel', prompt: 'x'.repeat(4001), model: 'llama3.2:latest' });
  assert.strictEqual(lastReply().success, false, 'oversize prompt rejected');

  reset();
  okHandler(fakeEvent, { agentId: 'sentinel', prompt: '', model: 'llama3.2:latest' });
  assert.strictEqual(lastReply().success, false, 'empty prompt rejected');
  console.log('ok prompt-agent validation');
}

// ── checkProcesses: exact comm match, no substring bleed ─────────────
{
  // Feed a process table where a standing service contains an agent substring.
  execImpl = (file, args, cb) => {
    calls.execFile.push({ file, args });
    cb(null, 'zoth-hermes-gateway\nmy-maya-helper\nhexstrike_server\nhermes\n');
  };
  reset();
  handlers['get-state'](fakeEvent);
  // get-state first hits http 127.0.0.1:11434 — offline here, error path runs
  // checkProcesses asynchronously; poll for the reply.
  const wait = () => new Promise((r) => {
    const t = setInterval(() => {
      const s = fakeEvent.replies.find((p) => p.agents);
      if (s) { clearInterval(t); r(s); }
    }, 20);
    setTimeout(() => { clearInterval(t); r(null); }, 3000);
  });
  wait().then((state) => {
    assert.ok(state, 'state-update arrived');
    const byId = Object.fromEntries(state.agents.map((a) => [a.id, a.active]));
    assert.strictEqual(byId.hexstrike, true, 'hexstrike_server comm matches');
    assert.strictEqual(byId.hermes, true, 'exact hermes comm matches');
    assert.strictEqual(byId.maya, false, 'my-maya-helper must NOT match maya');
    assert.strictEqual(byId.sentinel, false);
    console.log('ok checkProcesses exact-comm');
  }).catch((e) => { console.error(e); process.exit(1); });
}
