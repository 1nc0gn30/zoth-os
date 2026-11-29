const ipcRenderer = window.zothIpc; // preload bridge (contextIsolation)

let currentAgent = 'sentinel';
let currentModel = 'llama3.2:latest';
let stateData = null;

const agentsList = document.getElementById('agents-list');
const mcpList = document.getElementById('mcp-list');
const activeAgentTitle = document.getElementById('active-agent-title');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');

// Escape untrusted text (agent names, MCP registry entries, Ollama model
// names, model responses) before it reaches innerHTML. Without this, a
// crafted model/MCP string executes script in this privileged renderer.
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function refreshState() {
  ipcRenderer.send('get-state');
}
document.getElementById('btn-refresh').addEventListener('click', refreshState);

ipcRenderer.on('state-update', (event, data) => {
  stateData = data;
  renderAgents(data.agents);
  renderMcp(data.mcpServers);
  document.getElementById('stat-agents').textContent = `${data.agents.length} REGISTERED`;
  document.getElementById('stat-mcp').textContent = `${Object.keys(data.mcpServers).length} ACTIVE`;
});

function renderAgents(agents) {
  agentsList.innerHTML = '';
  agents.forEach(ag => {
    const card = document.createElement('div');
    card.className = `agent-card ${ag.id === currentAgent ? 'selected' : ''}`;
    card.dataset.agent = ag.id;
    const nameEl = document.createElement('div');
    nameEl.className = 'agent-top';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'agent-name';
    nameSpan.textContent = ag.name;
    const badge = document.createElement('span');
    badge.className = `badge ${ag.active ? 'active' : 'inactive'}`;
    badge.textContent = ag.active ? 'RUNNING' : 'IDLE';
    nameEl.appendChild(nameSpan);
    nameEl.appendChild(badge);
    const roleEl = document.createElement('div');
    roleEl.className = 'agent-role';
    roleEl.textContent = ag.role;
    const footer = document.createElement('div');
    footer.className = 'agent-footer';
    const meta = document.createElement('span');
    meta.textContent = `${ag.model} [${ag.ring}]`;
    const btnWrap = document.createElement('div');
    btnWrap.style.display = 'flex';
    btnWrap.style.gap = '4px';
    const btn = document.createElement('button');
    btn.className = ag.active ? 'danger' : 'primary';
    btn.style.padding = '1px 6px';
    btn.style.fontSize = '7.5px';
    btn.dataset.agent = ag.id;
    btn.dataset.action = ag.active ? 'stop' : 'start';
    btn.textContent = ag.active ? 'STOP' : 'START';
    btnWrap.appendChild(btn);
    footer.appendChild(meta);
    footer.appendChild(btnWrap);
    card.appendChild(nameEl);
    card.appendChild(roleEl);
    card.appendChild(footer);
    card.addEventListener('click', () => selectAgent(ag));
    agentsList.appendChild(card);
  });
}

// Delegated START/STOP (CSP has no 'unsafe-inline', so no inline onclick).
agentsList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-agent]');
  if (!btn) return;
  e.stopPropagation();
  ipcRenderer.send('trigger-agent', { agentId: btn.dataset.agent, action: btn.dataset.action });
});

function renderMcp(mcpServers) {
  mcpList.innerHTML = '';
  Object.keys(mcpServers).forEach(key => {
    const s = mcpServers[key];
    const item = document.createElement('div');
    item.className = 'mcp-item';
    const top = document.createElement('div');
    top.className = 'mcp-top';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = `⚡ ${key}`;
    const ringSpan = document.createElement('span');
    ringSpan.style.fontSize = '7.5px';
    ringSpan.style.color = 'var(--gold)';
    ringSpan.textContent = (s && s.security_ring) || 'Ring 2';
    top.appendChild(nameSpan);
    top.appendChild(ringSpan);
    const desc = document.createElement('div');
    desc.className = 'mcp-desc';
    desc.textContent = (s && s.description) || 'Native tool server';
    item.appendChild(top);
    item.appendChild(desc);
    mcpList.appendChild(item);
  });
}

function selectAgent(ag) {
  currentAgent = ag.id;
  currentModel = ag.model;
  activeAgentTitle.textContent = `DISPATCH TO: ${ag.name.toUpperCase()}`;
  if (stateData) renderAgents(stateData.agents);
}

ipcRenderer.on('agent-action-result', () => {
  setTimeout(refreshState, 1000);
});

// ── Chat & Prompt Dispatch ────────────────────────────────────────────
function dispatchPrompt() {
  const prompt = chatInput.value.trim();
  if (!prompt) return;
  chatInput.value = '';

  // Append user bubble
  const uBubble = document.createElement('div');
  uBubble.className = 'chat-bubble user';
  uBubble.textContent = `[TO ${currentAgent.toUpperCase()}]: ${prompt}`;
  chatMessages.appendChild(uBubble);

  // Append agent response placeholder
  const aBubble = document.createElement('div');
  aBubble.className = 'chat-bubble agent';
  const waiting = document.createElement('i');
  waiting.textContent = `${currentAgent.toUpperCase()} processing task via ${currentModel}...`;
  aBubble.appendChild(waiting);
  chatMessages.appendChild(aBubble);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  ipcRenderer.send('prompt-agent', {
    agentId: currentAgent,
    prompt: prompt,
    model: currentModel
  });

  ipcRenderer.once('prompt-response', (event, res) => {
    aBubble.innerHTML = '';
    const label = document.createElement('b');
    label.textContent = `${String(res.agentId).toUpperCase()} RESPONSE:`;
    aBubble.appendChild(label);
    aBubble.appendChild(document.createElement('br'));
    // Model text is untrusted: escape, then restore line breaks.
    const lines = String(res.text).split('\n');
    lines.forEach((line, i) => {
      if (i > 0) aBubble.appendChild(document.createElement('br'));
      aBubble.appendChild(document.createTextNode(line));
    });
    chatMessages.scrollTop = chatMessages.scrollHeight;
  });
}

document.getElementById('btn-send-prompt').addEventListener('click', dispatchPrompt);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') dispatchPrompt();
});

// Initial boot fetch
refreshState();
setInterval(refreshState, 5000);
