const ipcRenderer = window.zothIpc; // preload bridge (contextIsolation)

let allTools = [];
let currentFilter = 'All';
let searchQuery = '';

const grid = document.getElementById('tools-grid');
const searchInput = document.getElementById('search-input');
const activeDomainLbl = document.getElementById('active-domain-lbl');
const statTotal = document.getElementById('stat-total');
const statInstalled = document.getElementById('stat-installed');
const statAvailable = document.getElementById('stat-available');
const tabsBar = document.getElementById('tabs-bar');

function refreshTools() {
  ipcRenderer.send('get-ai-tools');
}

ipcRenderer.on('ai-tools-list', (event, tools) => {
  allTools = tools;
  updateStats();
  render();
});

function updateStats() {
  const installedCount = allTools.filter(t => t.installed).length;
  statTotal.textContent = allTools.length;
  statInstalled.textContent = installedCount;
  statAvailable.textContent = allTools.length - installedCount;
}

function render() {
  grid.innerHTML = '';

  const filtered = allTools.filter(t => {
    const matchesDomain = currentFilter === 'All' || t.domain === currentFilter;
    const matchesSearch = !searchQuery ||
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.desc.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesDomain && matchesSearch;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.style.gridColumn = '1/-1';
    empty.style.textAlign = 'center';
    empty.style.color = 'var(--text-dim)';
    empty.style.padding = '40px';
    empty.textContent = 'No AI tools matched your query.';
    grid.appendChild(empty);
    return;
  }

  filtered.forEach(t => {
    const card = document.createElement('div');
    card.className = 'tool-card';

    const top = document.createElement('div');

    const header = document.createElement('div');
    header.className = 'card-header';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tool-name';
    nameSpan.textContent = t.name;
    const domainSpan = document.createElement('span');
    domainSpan.className = 'domain-badge';
    domainSpan.textContent = t.domain;
    header.appendChild(nameSpan);
    header.appendChild(domainSpan);

    const desc = document.createElement('div');
    desc.className = 'tool-desc';
    desc.textContent = t.desc;

    top.appendChild(header);
    top.appendChild(desc);

    const footer = document.createElement('div');
    footer.className = 'card-footer';
    const status = document.createElement('span');
    status.className = 'status-badge ' + (t.installed ? 'installed' : 'uninstalled');
    status.textContent = t.installed ? '● INSTALLED' : '○ AVAILABLE';
    const btnWrap = document.createElement('div');
    const btn = document.createElement('button');
    btn.className = t.installed ? 'action-btn' : 'action-btn install';
    btn.dataset.toolId = t.id;
    btn.dataset.action = t.installed ? 'launch' : 'install';
    btn.textContent = t.installed ? 'LAUNCH' : 'INSTALL';
    btnWrap.appendChild(btn);
    footer.appendChild(status);
    footer.appendChild(btnWrap);

    card.appendChild(top);
    card.appendChild(footer);
    grid.appendChild(card);
  });
}

// Delegated LAUNCH/INSTALL (CSP has no 'unsafe-inline', so no inline onclick).
// The main process pins ids to its own catalog — the renderer never sends
// binary names or install commands.
grid.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-tool-id]');
  if (!btn) return;
  if (btn.dataset.action === 'launch') {
    ipcRenderer.send('launch-ai-tool', btn.dataset.toolId);
  } else {
    ipcRenderer.send('install-ai-tool', { id: btn.dataset.toolId });
  }
});

// Delegated domain tabs (no inline onclick).
tabsBar.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-domain]');
  if (!btn) return;
  filterDomain(btn.dataset.domain);
});

function filterDomain(domain) {
  currentFilter = domain;
  activeDomainLbl.textContent = domain.toUpperCase();
  tabsBar.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.domain === domain);
  });
  render();
}

ipcRenderer.on('install-complete', () => {
  setTimeout(refreshTools, 1000);
});

searchInput.addEventListener('input', (e) => {
  searchQuery = e.target.value.trim();
  render();
});

refreshTools();
setInterval(refreshTools, 10000);
