"""L1–L5 guardrail tests for zoth-hub (stdlib-only server + static UI)."""
import json
import re
import subprocess
import threading
import urllib.error
import urllib.request
from http.server import HTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
HUB = ROOT / "hub_server.py"

import importlib.util

_spec = importlib.util.spec_from_file_location("zoth_hub_server", HUB)
hub = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hub)


@pytest.fixture()
def server():
    handler = hub.make_handler(hub.CATALOG_PATH, hub.PUBLIC_DIR, 0)
    httpd = hub.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield port
    finally:
        httpd.shutdown()
        httpd.server_close()


def req(port, path, method=None, body=None, raw=False):
    data = body if isinstance(body, bytes) else (
        json.dumps(body).encode() if body is not None else None)
    if method is None:
        method = "POST" if data is not None else "GET"
    r = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, method=method)
    if body is not None:
        r.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(r, timeout=5) as resp:
            payload = resp.read()
            return resp.status, dict(resp.headers), payload
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def test_health_shape(server):
    status, headers, body = req(server, "/health")
    assert status == 200
    d = json.loads(body)
    assert d["service"] == "zoth-hub" and d["version"] == hub.__version__
    assert d["total_items"] == 97 and d["categories"] == 6
    assert "frame-ancestors" in headers.get("Content-Security-Policy", "")
    assert "X-Frame-Options" not in headers
    assert headers.get("X-Content-Type-Options") == "nosniff"


def test_catalog_honesty_and_filters(server):
    status, _, body = req(server, "/api/catalog")
    assert status == 200
    d = json.loads(body)
    assert len(d["items"]) == d["summary"]["total"] == 97
    for it in d["items"]:
        assert it["status"] in ("running", "installed_cli", "browser_ready", "not_installed")
        assert set(it["capabilities"]) == {"can_open_local", "can_launch_cli", "can_open_browser"}
    status, _, body = req(server, "/api/catalog?category=security-privacy")
    d = json.loads(body)
    assert d["filtered_count"] == len(d["items"]) > 0
    assert all(i["category_id"] == "security-privacy" for i in d["items"])
    status, _, body = req(server, "/api/catalog?q=zoth-studio-v2")
    d = json.loads(body)
    assert any(i["id"] == "zoth-studio-v2" for i in d["items"])


def test_catalog_ids_match_launch_allowlist():
    raw = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
    assert len(raw["items"]) == 97
    for entry in raw["items"]:
        ident = entry.get("id", "")
        assert re.fullmatch(r"[A-Za-z0-9\-_.]{1,80}", ident), f"bad id: {ident!r}"


def test_launch_rejects_unknown_and_evil_ids(server):
    for bad in ("no-such-tool", "../../etc/hostname", "<script>alert(1)</script>", "a" * 81, ""):
        status, _, body = req(server, "/api/launch", body={"id": bad, "mode": "auto"})
        assert status in (400, 404), f"{bad!r} -> {status}"
        d = json.loads(body)
        assert d.get("ok") in (False, None)


def test_launch_rejects_bad_payloads(server):
    status, _, _ = req(server, "/api/launch", body={"mode": "auto"})
    assert status == 400
    status, _, _ = req(server, "/api/launch", body={"id": "zoth-hub", "mode": "rm -rf"})
    assert status == 400
    status, _, _ = req(server, "/api/launch", body=["not", "an", "object"])
    assert status == 400
    status, _, _ = req(server, "/api/launch", method="POST")
    assert status == 400
    # Malformed JSON bytes
    status, _, _ = req(server, "/api/launch", body=b"{not json")
    assert status == 400


def test_launch_oversize_body_is_413(server):
    big = b'{"id":"' + b"x" * 9000 + b'"}'
    status, _, body = req(server, "/api/launch", body=big)
    assert status == 413, f"expected 413, got {status}"
    assert b"too large" in body.lower()


def test_launch_wrong_path_is_404(server):
    status, _, _ = req(server, "/api/launcher", body={"id": "zoth-hub"})
    assert status == 404


def test_static_traversal_blocked(server):
    for path, want in (("/../../etc/hostname", 403), ("/nope-xyz", 404)):
        status, _, body = req(server, path)
        assert status == want, f"{path} -> {status}"
    assert b"root:" not in body


def test_static_root_headers(server):
    status, headers, body = req(server, "/")
    assert status == 200
    assert body.lstrip().startswith(b"<!DOCTYPE html")
    assert "frame-ancestors" in headers.get("Content-Security-Policy", "")
    assert "X-Frame-Options" not in headers


def test_no_home_path_leak_in_api(server):
    from pathlib import Path as _P
    status, _, body = req(server, "/api/catalog")
    assert status == 200
    home = str(_P.home())
    assert home not in body.decode("utf-8"), "literal home dir must not reach the DOM"
    assert hub._display_path(home + "/.local/bin/x") == "~/.local/bin/x"
    assert hub._display_path("/usr/bin/x") == "/usr/bin/x"
    assert hub._display_path(None) is None


def test_launch_dry_run_unit(tmp_path, monkeypatch):
    cat = {
        "items": [{
            "id": "demo-web", "name": "Demo Web", "category_id": "web-dev",
            "live_url": "https://example.com/", "local_url": "",
            "studio_url": "", "cli_bins": [], "local_port": None,
        }],
        "categories": [],
    }
    catalog = tmp_path / "catalog.json"
    catalog.write_text(json.dumps(cat), encoding="utf-8")
    monkeypatch.setattr(hub, "_find_browser_cmd", lambda: "/bin/echo")
    res = hub.launch_catalog_item("demo-web", mode="auto", catalog_path=catalog, dry_run=True)
    assert res["ok"] and res["mode"] == "browser"
    assert res["argv"] == ["/bin/echo", "https://example.com/"]
    assert res["dry_run"] is True and res["pid"] is None
    with pytest.raises(KeyError):
        hub.launch_catalog_item("ghost<script>", catalog_path=catalog, dry_run=True)
    with pytest.raises(KeyError):
        hub.launch_catalog_item("missing", catalog_path=catalog, dry_run=True)
    with pytest.raises(ValueError):
        hub.launch_catalog_item("demo-web", mode="evil", catalog_path=catalog, dry_run=True)


def test_js_syntax():
    res = subprocess.run(["node", "--check", str(ROOT / "public" / "app.js")],
                         capture_output=True, text=True, timeout=30)
    assert res.returncode == 0, res.stderr


def test_sort_control_present_and_delegated():
    html = (ROOT / "public" / "index.html").read_text(encoding="utf-8")
    js = (ROOT / "public" / "app.js").read_text(encoding="utf-8")
    assert 'id="sortSelect"' in html
    for mode in ("catalog", "name-asc", "name-desc", "status", "port"):
        assert f'value="{mode}"' in html, f"missing sort option {mode}"
    assert "onchange=" not in html.lower() and "onclick=" not in html.lower()
    assert "onclick=" not in js.lower() and "onchange=" not in js.lower()
    assert "getSortedItems" in js and "zoth-hub-sort" in js
    assert '"change"' in js and "sortSelect" in js


def test_sort_orders_grid_via_node():
    res = subprocess.run(["node", str(ROOT / "tests" / "sort_probe.mjs")],
                         capture_output=True, text=True, timeout=60)
    assert res.returncode == 0, res.stdout + res.stderr
    assert "SORT-PROBE PASS" in res.stdout


def test_readme_flags_exist_in_help():
    flags = set(re.findall(r"--([a-z][a-z-]+)", (ROOT / "README.md").read_text(encoding="utf-8")))
    assert flags >= {"no-browser", "port", "status", "list", "json"}
    res = subprocess.run(["python3", str(HUB), "--help"], capture_output=True, text=True, timeout=15)
    assert res.returncode == 0
    for flag in flags:
        assert f"--{flag}" in res.stdout, f"README documents --{flag} but CLI lacks it"
