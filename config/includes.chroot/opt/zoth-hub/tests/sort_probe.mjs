// sort_probe.mjs — behavior probe for the zoth-hub client-side sort control.
// Loads the SHIPPED public/app.js with a stub DOM, feeds a fixture catalog
// through a stub fetch(), drives the real change/reset listeners, and asserts
// the rendered grid order per sort mode. Exit 0 on PASS, 1 on failure.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const appSource = readFileSync(join(ROOT, "public", "app.js"), "utf-8");

function makeEl() {
  return {
    textContent: "",
    innerHTML: "",
    hidden: true,
    disabled: false,
    value: "",
    listeners: {},
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    getAttribute() { return null; },
    setAttribute() {},
    querySelectorAll() { return []; },
    focus() {},
  };
}

const ids = [
  "statTotal", "statRunning", "statInstalled", "statBrowser", "statProbeMeta",
  "categoryTabs", "searchInput", "clearSearch", "sortSelect", "activeHeading",
  "resultsCount", "toolGrid", "emptyState", "resetFiltersBtn", "refreshBtn",
  "themeToggle", "themeIcon", "themeLabel", "detailModal", "modalClose",
  "modalCategory", "modalTitle", "modalStatusRow", "modalDesc", "modalSpecs",
  "modalPull", "modalActions", "copyCmdBtn", "copySolanaBtn", "toast",
];
const els = Object.fromEntries(ids.map((id) => [id, makeEl()]));

const docListeners = {};
const fakeDocument = {
  getElementById: (id) => els[id] || makeEl(),
  querySelectorAll: () => [],
  addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
  documentElement: { getAttribute: () => "dark", setAttribute: () => {} },
  activeElement: null,
};

const store = {};
globalThis.document = fakeDocument;
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
};
globalThis.window = { open: () => {} };

function item(id, name, status, local_port) {
  return {
    id, name, status, local_port, category_id: "cat-a", category: "Cat A",
    original_category: "Cat A", description: "fixture", cli_bins: [],
    capabilities: { can_open_local: false, can_launch_cli: false, can_open_browser: false },
    status_label: status, version: "1.0", execution_type: "web", core_app: false,
    runtime_summary: "r", pull: "", live_url: "", studio_url: "", local_url: "", github: "",
  };
}
const fixture = {
  summary: { total: 4, running: 1, installed_cli: 1, browser_ready: 1 },
  probe_ms: 1,
  host: "localhost",
  categories: [],
  items: [
    item("mango-svc", "Mango Service", "not_installed", null),
    item("apple-svc", "Apple Service", "running", 8195),
    item("zebra-svc", "Zebra Service", "installed_cli", 8080),
    item("kiwi-svc", "Kiwi Service", "browser_ready", null),
  ],
};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => fixture });

eval(appSource);
await new Promise((r) => setTimeout(r, 50));

function gridOrder() {
  return [...els.toolGrid.innerHTML.matchAll(/<article[^>]*data-id="([^"]+)"/g)].map((m) => m[1]);
}
function fire(el, type) {
  for (const fn of el.listeners[type] || []) fn();
}
function setSort(mode) {
  els.sortSelect.value = mode;
  fire(els.sortSelect, "change");
}

const EXPECTED = {
  catalog: ["mango-svc", "apple-svc", "zebra-svc", "kiwi-svc"],
  "name-asc": ["apple-svc", "kiwi-svc", "mango-svc", "zebra-svc"],
  "name-desc": ["zebra-svc", "mango-svc", "kiwi-svc", "apple-svc"],
  status: ["apple-svc", "zebra-svc", "kiwi-svc", "mango-svc"],
  port: ["zebra-svc", "apple-svc", "kiwi-svc", "mango-svc"],
};

let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "ok" : "FAIL"} ${label}: [${actual.join(", ")}]`);
  if (!ok) {
    console.log(`     expected: [${expected.join(", ")}]`);
    failures += 1;
  }
}

check("initial catalog order", gridOrder(), EXPECTED.catalog);
for (const mode of ["name-asc", "name-desc", "status", "port"]) {
  setSort(mode);
  check(`sort=${mode}`, gridOrder(), EXPECTED[mode]);
}
setSort("evil-mode");
check("invalid mode falls back to catalog", gridOrder(), EXPECTED.catalog);
setSort("name-asc");
fire(els.resetFiltersBtn, "click");
check("reset restores catalog order", gridOrder(), EXPECTED.catalog);
check("reset restores select value", [els.sortSelect.value], ["catalog"]);
check("choice persists to localStorage", [store["zoth-hub-sort"]], ["catalog"]);

if (failures > 0) {
  console.log(`SORT-PROBE FAIL (${failures})`);
  process.exit(1);
}
console.log("SORT-PROBE PASS");
