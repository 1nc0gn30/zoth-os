// Preload bridge (contextIsolation). The no-op fallback only ever engages
// outside Electron (e.g. headless preview) — inside the app the real bridge
// is always present. It also lets the page load with zero console errors.
const ipcRenderer = window.zothIpc || { send() {}, on() {}, once() {} };

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The config path is the operator's own home dir; never render it literally.
function displayPath(p) {
  if (typeof p !== 'string') return '';
  return p.replace(/^\/home\/[^/]+/, '~').replace(/^\/root/, '~');
}

let currentConfig = { mcpServers: {} };
let currentHealthReport = [];
let editingServerId = null;

const statServersCount = document.getElementById('stat-servers-count');
const statConfigPath = document.getElementById('stat-config-path');
const serversGrid = document.getElementById('servers-grid');
const toolsTableBody = document.getElementById('tools-table-body');
const testerServerSelect = document.getElementById('tester-server-select');
const consoleOutput = document.getElementById('console-output');
const modalServer = document.getElementById('modal-server');

// ── Lifecycle & Data Loading ──────────────────────────────────────────

function refreshConfig() {
  ipcRenderer.send('get-mcp-config');
  ipcRenderer.send('health-mcp-check');
}

ipcRenderer.on('mcp-config-data', (event, res) => {
  if (res.success) {
    currentConfig = res.data || { mcpServers: {} };
    statConfigPath.textContent = displayPath(res.configPath);
    statServersCount.textContent = Object.keys(currentConfig.mcpServers || {}).length;
    renderServers();
    renderToolMatrix();
    populateTesterSelect();
  } else {
    statConfigPath.textContent = 'Error: ' + res.error;
  }
});

ipcRenderer.on('health-mcp-result', (event, res) => {
  if (res.success) {
    currentHealthReport = res.report || [];
    renderServers();
    renderToolMatrix();
  }
});

// ── Tab Switching ─────────────────────────────────────────────────────

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
  });
  document.querySelectorAll('.tab-content').forEach(tab => {
    tab.classList.toggle('active', tab.id === `tab-${tabName}`);
  });
}

// One delegated listener replaces every inline handler: server ids and
// descriptions come from the user-writable MCP config, so they travel as
// data-* attributes (never string-interpolated code) and render escaped.
document.addEventListener('click', (event) => {
  const btn = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
  if (!btn) return;
  const action = btn.getAttribute('data-action');
  const id = btn.getAttribute('data-id');
  if (action === 'tab') switchTab(btn.getAttribute('data-tab'));
  else if (action === 'add-server') openAddServerModal();
  else if (action === 'sync') syncConfig();
  else if (action === 'start-daemons') startDaemons();
  else if (action === 'stop-daemons') stopDaemons();
  else if (action === 'refresh') refreshConfig();
  else if (action === 'run-test') runToolTest();
  else if (action === 'close-modal') closeModal();
  else if (action === 'save-modal') saveModalServer();
  else if (action === 'test-server') testServer(id);
  else if (action === 'edit-server') openEditServerModal(id);
  else if (action === 'delete-server') deleteServer(id);
});

document.getElementById('server-search').addEventListener('input', renderServers);
document.getElementById('tester-server-select').addEventListener('change', updateTesterTools);

// The tester dropdown previously called a function that did not exist
// (ReferenceError on every change). It now hints the tool input instead.
function updateTesterTools() {
  const sel = document.getElementById('tester-server-select');
  const toolInput = document.getElementById('tester-tool-input');
  if (sel && toolInput) {
    toolInput.placeholder = sel.value ? `e.g. ${sel.value}_tool, execute_scan, query` : 'e.g. read_file, execute_scan, query';
  }
}

// ── Render Servers Registry ───────────────────────────────────────────

function renderServers() {
  if (!serversGrid) return;
  serversGrid.innerHTML = '';

  const filter = (document.getElementById('server-search')?.value || '').toLowerCase();
  const servers = currentConfig.mcpServers || {};

  Object.keys(servers).forEach(id => {
    const srv = servers[id];
    const cmdStr = `${srv.command || ''} ${(srv.args || []).join(' ')}`.trim();
    const ring = srv.securityRing || 'RING_2_TOOLMASTER';
    const desc = srv.description || 'No description provided';
    const sandbox = srv.sandbox || '/tmp';

    if (filter && !id.toLowerCase().includes(filter) && !cmdStr.toLowerCase().includes(filter) && !ring.toLowerCase().includes(filter)) {
      return;
    }

    const health = currentHealthReport.find(h => h.name === id);
    const isHealthy = health ? health.healthy : true;
    const ringClass = ring.includes('RING_0') ? 'ring-0' : (ring.includes('RING_1') ? 'ring-1' : 'ring-2');

    const card = document.createElement('div');
    card.className = `server-card ${ringClass}`;
    card.innerHTML = `
      <div class="card-top">
        <span class="server-title">${escapeHtml(id)}</span>
        <span class="ring-tag ${ringClass}">${escapeHtml(ring.replace('_TOOLMASTER', '').replace('_SYSADMIN', '').replace('_SOVEREIGN', ''))}</span>
      </div>
      <div class="server-desc">${escapeHtml(desc)}</div>
      <div class="server-cmd"><strong>CMD:</strong> ${escapeHtml(cmdStr)}</div>
      <div style="font-size:10px; color:var(--text-dim);">
        <strong>SANDBOX:</strong> <span style="color:var(--primary);">${escapeHtml(sandbox)}</span>
      </div>
      <div class="card-actions">
        <span class="status-lbl ${isHealthy ? 'online' : 'standby'}">
          ${isHealthy ? '● READY / HEALTHY' : '▲ STANDBY (FALLBACK)'}
        </span>
        <div style="display:flex; gap:6px;">
          <button class="btn" style="padding:3px 8px; font-size:9px;" data-action="test-server" data-id="${escapeHtml(id)}">TEST</button>
          <button class="btn btn-gold" style="padding:3px 8px; font-size:9px;" data-action="edit-server" data-id="${escapeHtml(id)}">EDIT</button>
          <button class="btn btn-red" style="padding:3px 8px; font-size:9px;" data-action="delete-server" data-id="${escapeHtml(id)}">DEL</button>
        </div>
      </div>
    `;
    serversGrid.appendChild(card);
  });
}

// ── Render Tool Matrix ────────────────────────────────────────────────

function renderToolMatrix() {
  if (!toolsTableBody) return;
  toolsTableBody.innerHTML = '';

  const servers = currentConfig.mcpServers || {};

  Object.keys(servers).forEach(id => {
    const srv = servers[id];
    const tr = document.createElement('tr');
    const ring = srv.securityRing || 'RING_2_TOOLMASTER';
    const ringClass = ring.includes('RING_0') ? 'ring-0' : (ring.includes('RING_1') ? 'ring-1' : 'ring-2');
    const mode = srv.offline ? '<span style="color:var(--secondary);">[OFFLINE]</span>' : '<span style="color:var(--yellow);">[NET-REQ]</span>';

    tr.innerHTML = `
      <td style="font-weight:800; color:var(--text);">${escapeHtml(id)}</td>
      <td><span class="ring-tag ${ringClass}">${escapeHtml(ring)}</span></td>
      <td style="color:var(--primary);">${escapeHtml(srv.sandbox || '/tmp')}</td>
      <td>${mode}</td>
      <td style="color:var(--text-dim);">${escapeHtml(srv.description || 'N/A')}</td>
    `;
    toolsTableBody.appendChild(tr);
  });
}

// ── Populate Tester Dropdown ──────────────────────────────────────────

function populateTesterSelect() {
  if (!testerServerSelect) return;
  testerServerSelect.innerHTML = '';

  const servers = currentConfig.mcpServers || {};
  Object.keys(servers).forEach(id => {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = `${id} (${servers[id].securityRing || 'RING_2'})`;
    testerServerSelect.appendChild(opt);
  });
}

// ── Tester Actions ────────────────────────────────────────────────────

function runToolTest() {
  const serverName = testerServerSelect.value;
  const toolName = document.getElementById('tester-tool-input').value.trim();
  const rawArgs = document.getElementById('tester-args-input').value.trim();

  if (!serverName) return alert('Select an MCP server');

  let parsedArgs = {};
  if (rawArgs) {
    try {
      parsedArgs = JSON.parse(rawArgs);
    } catch (e) {
      return alert('Invalid JSON arguments: ' + e.message);
    }
  }

  consoleOutput.textContent = `[*] Invoking test on server [${serverName}]...\n`;
  ipcRenderer.send('execute-tool-prompt', {
    serverName,
    toolName,
    inputArgs: parsedArgs
  });
};

ipcRenderer.on('tool-prompt-result', (event, res) => {
  consoleOutput.textContent = res.output;
});

// ── Server Test & Daemon Controls ────────────────────────────────────

function testServer(name) {
  switchTab('tester');
  testerServerSelect.value = name;
  runToolTest();
};

function syncConfig() {
  document.getElementById('footer-status').textContent = 'SYNCING CONFIG...';
  ipcRenderer.send('sync-mcp-config');
};

ipcRenderer.on('sync-mcp-config-result', (event, res) => {
  document.getElementById('footer-status').textContent = 'SYNC COMPLETE';
  alert(res.log || 'Synced master config to all agent runtimes!');
});

function startDaemons() {
  document.getElementById('footer-status').textContent = 'STARTING DAEMONS...';
  ipcRenderer.send('start-all-daemons');
};

function stopDaemons() {
  document.getElementById('footer-status').textContent = 'STOPPING DAEMONS...';
  ipcRenderer.send('stop-all-daemons');
};

ipcRenderer.on('daemon-action-result', (event, res) => {
  document.getElementById('footer-status').textContent = res.success ? 'DAEMON ACTION COMPLETED' : 'DAEMON ACTION ERROR';
  alert(res.log);
  refreshConfig();
});

// ── Modal Workflows ───────────────────────────────────────────────────

function openAddServerModal() {
  editingServerId = null;
  document.getElementById('modal-server-title').textContent = 'ADD NEW MCP SERVER';
  document.getElementById('modal-id').value = '';
  document.getElementById('modal-id').disabled = false;
  document.getElementById('modal-cmd').value = '';
  document.getElementById('modal-args').value = '';
  document.getElementById('modal-ring').value = 'RING_2_TOOLMASTER';
  document.getElementById('modal-desc').value = '';
  document.getElementById('modal-sandbox').value = '~';
  modalServer.classList.add('active');
};

function openEditServerModal(id) {
  editingServerId = id;
  const srv = currentConfig.mcpServers[id];
  if (!srv) return;

  document.getElementById('modal-server-title').textContent = `EDIT SERVER [${id}]`;
  document.getElementById('modal-id').value = id;
  document.getElementById('modal-id').disabled = true;
  document.getElementById('modal-cmd').value = srv.command || '';
  document.getElementById('modal-args').value = (srv.args || []).join(', ');
  document.getElementById('modal-ring').value = srv.securityRing || 'RING_2_TOOLMASTER';
  document.getElementById('modal-desc').value = srv.description || '';
  document.getElementById('modal-sandbox').value = srv.sandbox || '~';
  modalServer.classList.add('active');
};

function closeModal() {
  modalServer.classList.remove('active');
};

function saveModalServer() {
  const id = document.getElementById('modal-id').value.trim();
  const cmd = document.getElementById('modal-cmd').value.trim();
  const rawArgs = document.getElementById('modal-args').value.trim();
  const ring = document.getElementById('modal-ring').value;
  const desc = document.getElementById('modal-desc').value.trim();
  const sandbox = document.getElementById('modal-sandbox').value.trim();

  if (!id || !cmd) {
    return alert('Server Identifier and Executable Command are required');
  }

  const args = rawArgs ? rawArgs.split(',').map(a => a.trim()).filter(Boolean) : [];

  if (!currentConfig.mcpServers) currentConfig.mcpServers = {};

  currentConfig.mcpServers[id] = {
    command: cmd,
    args: args,
    description: desc,
    offline: true,
    securityRing: ring,
    ring_level: ring.includes('RING_0') ? 0 : (ring.includes('RING_1') ? 1 : 2),
    sandbox: sandbox || '~'
  };

  ipcRenderer.send('save-mcp-config', currentConfig);
  closeModal();
};

ipcRenderer.on('save-mcp-config-result', (event, res) => {
  if (res.success) {
    refreshConfig();
  } else {
    alert('Failed to save config: ' + res.error);
  }
});

function deleteServer(id) {
  if (confirm(`Are you sure you want to remove MCP server '${id}'?`)) {
    delete currentConfig.mcpServers[id];
    ipcRenderer.send('save-mcp-config', currentConfig);
  }
};

// Initial load
refreshConfig();
