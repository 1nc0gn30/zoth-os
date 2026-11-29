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

let tools = [];
let bundles = {};
let currentTab = 'all';
let statusFilter = 'all'; // 'all' | 'ready' | 'missing'
let searchQuery = '';

const mainContent = document.getElementById('main-content');
const searchInput = document.getElementById('search-input');
const logDrawer = document.getElementById('log-drawer');
const logBody = document.getElementById('log-body');
const logTitle = document.getElementById('log-title');
const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');

// Init
window.addEventListener('DOMContentLoaded', () => {
  refreshTools();

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    render();
  });
});

function refreshTools() {
  ipcRenderer.send('get-tools');
  ipcRenderer.send('get-bundles');
}

// ── IPC Handlers ─────────────────────────────────────────────────────────────
ipcRenderer.on('set-tab', (_event, tabName) => {
  switchTab(tabName);
});

ipcRenderer.on('tools-list', (_event, data) => {
  tools = data;
  updateTelemetry();
  render();
});

ipcRenderer.on('bundles-list', (_event, data) => {
  bundles = data;
  if (currentTab === 'bundles') render();
});

ipcRenderer.on('install-start', (_event, d) => {
  showDrawer(`✦ PROVISIONING: ${d.label.toUpperCase()} (${d.total} TOOLS)...`);
  progressFill.style.width = '0%';
  progressText.textContent = `0% (0/${d.total})`;
  appendLog(`\n=======================================================\n[+] Initiating non-stop unattended provisioning for: ${d.label}\n=======================================================\n`);
});

ipcRenderer.on('install-log', (_event, d) => {
  const text = d.text;
  
  // Parse PROGRESS:curr:total:pct:pkg
  const match = text.match(/PROGRESS:(\d+):(\d+):(\d+):([\w\-.]+)/);
  if (match) {
    const [, curr, total, pct, pkg] = match;
    progressFill.style.width = `${pct}%`;
    progressText.textContent = `${pct}% (${curr}/${total})`;
    logTitle.textContent = `PROVISIONING [${curr}/${total}]: ${pkg}`;
  }

  const finalMatch = text.match(/PROGRESS_FINAL:(\d+):(\d+):(\d+)/);
  if (finalMatch) {
    const [, success, skipped, total] = finalMatch;
    progressFill.style.width = '100%';
    progressText.textContent = `100% (${total}/${total})`;
    logTitle.textContent = `COMPLETE: ${success} INSTALLED, ${skipped} SKIPPED`;
  }

  appendLog(text);
});

ipcRenderer.on('install-done', (_event, _d) => {
  appendLog(`\n[✓] Provisioning task finished. Refreshing live tool status...\n`);
  refreshTools();
});

ipcRenderer.on('fix-complete', (_event, d) => {
  appendLog(`\n[✓] Permissions & symlink repairs finished: ${d.success ? 'Success' : 'Check logs'}\n`);
  refreshTools();
});

// ── Telemetry Updates ────────────────────────────────────────────────────────
function updateTelemetry() {
  const total = tools.length;
  const ready = tools.filter(t => t.installed).length;
  const missing = total - ready;
  const pct = total > 0 ? Math.round((ready / total) * 100) : 0;

  document.getElementById('tele-total').textContent = total;
  document.getElementById('tele-ready').textContent = ready;
  document.getElementById('tele-missing').textContent = missing;
  document.getElementById('tele-health').textContent = `${pct}%`;

  const btnAll = document.getElementById('btn-install-all');
  if (btnAll) {
    btnAll.innerHTML = `<span>⚡ ONE-CLICK: INSTALL ALL (${missing} MISSING)</span>`;
    btnAll.style.opacity = missing === 0 ? '0.7' : '1.0';
  }
}

// ── Filters & Tabs ───────────────────────────────────────────────────────────
function switchTab(tabName) {
  currentTab = tabName;
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabName);
  });
  render();
}

function setStatusFilter(filter) {
  statusFilter = filter;
  document.querySelectorAll('.filter-chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === filter);
  });
  render();
}

// One delegated listener replaces all inline handlers: tool commands contain
// spaces and quotes (e.g. python3 -c "import …"), so they travel as escaped
// data-* attributes and resolve by id/cmd — never string-interpolated code.
document.addEventListener('click', (event) => {
  const btn = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
  if (!btn) return;
  const action = btn.getAttribute('data-action');
  if (action === 'tab') switchTab(btn.getAttribute('data-tab'));
  else if (action === 'filter') setStatusFilter(btn.getAttribute('data-filter'));
  else if (action === 'refresh') refreshTools();
  else if (action === 'run-launch') launchTool(btn.getAttribute('data-cmd'));
  else if (action === 'run-install') installSingleTool(btn.getAttribute('data-id'));
  else if (action === 'run-bundle') installBundle(btn.getAttribute('data-id'));
  else if (action === 'install-all') installAllMissing();
  else if (action === 'fix-permissions') fixPermissions();
  else if (action === 'open-tui') openTerminalTUI();
  else if (action === 'toggle-drawer') toggleDrawer();
  else if (action === 'clear-logs') clearLogs();
});

// ── Rendering View ───────────────────────────────────────────────────────────
function render() {
  if (currentTab === 'bundles') {
    renderBundlesView();
  } else {
    renderToolsView();
  }
}

function renderToolsView() {
  const filtered = tools.filter(t => {
    const matchesDomain = (currentTab === 'all') || (t.domain === currentTab);
    const matchesStatus = 
      (statusFilter === 'all') ||
      (statusFilter === 'ready' && t.installed) ||
      (statusFilter === 'missing' && !t.installed);
    const matchesSearch = !searchQuery || 
      t.name.toLowerCase().includes(searchQuery) ||
      t.desc.toLowerCase().includes(searchQuery) ||
      t.cmd.toLowerCase().includes(searchQuery) ||
      (t.pkg && t.pkg.toLowerCase().includes(searchQuery)) ||
      t.domain.toLowerCase().includes(searchQuery);
    return matchesDomain && matchesStatus && matchesSearch;
  });

  mainContent.innerHTML = `<div class="matrix-grid" id="tools-grid"></div>`;
  const container = document.getElementById('tools-grid');

  if (filtered.length === 0) {
    container.innerHTML = `
      <div style="grid-column: 1 / -1; padding: 48px; text-align: center; color: var(--text-dim);">
        <div style="font-size: 26px; color: var(--gold); margin-bottom: 10px;">✦ NO MATCHING TOOLS FOUND ✦</div>
        <div style="font-size: 12px;">No tools match your active filter criteria: "<strong>${escapeHtml(searchQuery || statusFilter)}</strong>"</div>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(t => `
    <div class="tool-card" id="card-${escapeHtml(t.id)}">
      <div class="card-top">
        <div class="tool-name">${escapeHtml(t.name)}</div>
        <div class="domain-tag ${escapeHtml(t.domain)}">${escapeHtml(t.domain)}</div>
      </div>
      <div class="tool-desc">${escapeHtml(t.desc)}</div>
      <div class="tool-recipe">
        <span style="color:var(--gold); font-size:8px;">📦</span>
        <span>${escapeHtml(t.pkg || t.cmd)}</span>
      </div>
      <div class="card-bottom">
        <div class="status-badge ${t.installed ? 'ready' : 'missing'}">
          ${t.installed ? 'READY' : 'AVAILABLE'}
        </div>
        <div>
          ${t.installed
            ? `<button class="btn-tool btn-launch" data-action="run-launch" data-cmd="${escapeHtml(t.cmd)}">LAUNCH 🚀</button>`
            : `<button class="btn-tool btn-install" data-action="run-install" data-id="${escapeHtml(t.id)}">INSTALL ⬇</button>`
          }
        </div>
      </div>
    </div>
  `).join('');
}

function renderBundlesView() {
  const bundleList = Object.values(bundles);
  mainContent.innerHTML = `<div class="bundle-grid" id="bundle-grid"></div>`;
  const container = document.getElementById('bundle-grid');

  container.innerHTML = bundleList.map(b => {
    const isReady = b.installed;
    const pct = b.count > 0 ? Math.round((b.installedCount / b.count) * 100) : 0;
    return `
      <div class="bundle-card">
        <div>
          <div class="b-header">
            <div class="b-tag">${escapeHtml(b.tag)}</div>
            <div class="b-count">${escapeHtml(String(b.installedCount))} / ${escapeHtml(String(b.count))} READY (${pct}%)</div>
          </div>
          <div class="b-title">
            <span>${escapeHtml(b.icon)}</span>
            <span>${escapeHtml(b.label)}</span>
          </div>
          <div class="b-desc">${escapeHtml(b.desc)}</div>
          <div class="b-progress-wrap">
            <div class="b-progress-fill" style="width: ${pct}%"></div>
          </div>
          <div class="b-chips">
            ${b.tools.slice(0, 12).map(name => `<span class="b-chip">${escapeHtml(name)}</span>`).join('')}
            ${b.tools.length > 12 ? `<span class="b-chip" style="color:var(--gold)">+${b.tools.length - 12} more</span>` : ''}
          </div>
        </div>
        <div class="b-footer">
          <div class="status-badge ${isReady ? 'ready' : 'missing'}">
            ${isReady ? '✦ 100% OPERATIONAL' : `${b.count - b.installedCount} TO PROVISION`}
          </div>
          <button class="btn-action ${isReady ? '' : 'btn-master'}" data-action="run-bundle" data-id="${escapeHtml(b.id)}">
            ${isReady ? 'RE-SYNC BUNDLE' : 'INSTALL BUNDLE'}
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// ── Action Handlers ──────────────────────────────────────────────────────────
function launchTool(cmd) {
  ipcRenderer.send('launch-tool', cmd);
};

function installSingleTool(toolId) {
  ipcRenderer.send('install-tool', toolId);
};

function installBundle(bundleId) {
  ipcRenderer.send('install-all', `bundle:${bundleId}`);
};

function installAllMissing() {
  if (currentTab !== 'all' && currentTab !== 'bundles') {
    ipcRenderer.send('install-all', `domain:${currentTab}`);
  } else {
    ipcRenderer.send('install-all', 'all');
  }
};

function fixPermissions() {
  showDrawer('✦ REPAIRING ZOTHOS ENVIRONMENT & PERMISSIONS...');
  ipcRenderer.send('fix-permissions');
};

function openTerminalTUI() {
  ipcRenderer.send('launch-tool', 'zoth-tool-nexus --tui');
};

// ── Drawer & Log Controls ────────────────────────────────────────────────────
function showDrawer(title) {
  logTitle.textContent = title;
  logDrawer.classList.add('active');
}

function toggleDrawer() {
  logDrawer.classList.toggle('active');
};

function clearLogs() {
  logBody.textContent = '';
};

function appendLog(text) {
  logBody.textContent += text;
  logBody.scrollTop = logBody.scrollHeight;
}
