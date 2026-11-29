"""#147 zoth-lock / zoth-sentry-live: static pins + crypto roundtrip + ephemeral HTTP proof."""

import json
import os
import py_compile
import subprocess
import threading
import time
import urllib.error
import urllib.request
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
ZOTH_LOCK = REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-lock"
PROOF_PORT = 18099


def _load(env_extra=None):
    env_extra = env_extra or {}
    for k, v in env_extra.items():
        os.environ[k] = v
    loader = SourceFileLoader("zoth_lock_repo", str(ZOTH_LOCK))
    spec = spec_from_loader(loader.name, loader)
    mod = module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def test_script_compiles():
    py_compile.compile(str(ZOTH_LOCK), doraise=True)


def test_cli_surface_readonly(tmp_path, monkeypatch):
    monkeypatch.setenv("ZOTH_LOCK_DIR", str(tmp_path / "cfg"))
    monkeypatch.setenv("ZOTH_SENTRY_DIR", str(tmp_path / "caps"))
    res = subprocess.run(
        ["python3", str(ZOTH_LOCK), "--help"],
        capture_output=True, text=True, timeout=15,
        env={**os.environ, "ZOTH_LOCK_DIR": str(tmp_path / "cfg")},
    )
    assert res.returncode == 0
    for flag in ("--lock", "--unlock", "--set-password", "--status",
                 "--room-sentry", "--lock-gated", "--sentry-test"):
        assert flag in res.stdout, f"missing CLI flag {flag}"


def test_no_inline_handlers_and_escaped_thumbs():
    src = ZOTH_LOCK.read_text(encoding="utf-8")
    html = src.split('_LIVE_VIEW_HTML = """')[1].split('"""')[0]
    assert "onclick=" not in html
    for action in ("toggle-arm", "snap", "lock", "reconnect"):
        assert f'data-action="{action}"' in html
    assert "addEventListener('click'" in html
    assert "escHtml(p)" in html
    assert "encodeURIComponent(p)" in html


def test_fleet_headers_and_no_xfo_in_handler():
    src = ZOTH_LOCK.read_text(encoding="utf-8")
    handler = src.split("class _Handler(BaseHTTPRequestHandler):")[1].split(
        "class _ReuseThreadingServer")[0]
    assert "X-Content-Type-Options" in handler
    assert "frame-ancestors 'self'" in handler
    assert "Referrer-Policy" in handler
    assert "send_header(\"X-Frame-Options\"" not in handler


def test_scrypt_record_and_captures_confinement():
    src = ZOTH_LOCK.read_text(encoding="utf-8")
    assert "hashlib.scrypt" in src
    assert "hmac.compare_digest" in src
    assert "os.chmod(HASH_PATH, 0o600)" in src
    assert "os.chmod(out_path, 0o600)" in src
    assert "os.chmod(SENTRY_DIR, 0o700)" in src
    assert ").name" in src  # captures route strips directories
    assert '(".jpg", ".jpeg", ".png")' in src
    assert '100.64.0.0/10' in src and '127.0.0.0/8' in src
    assert "masked_recipient" in src  # no plaintext phone on stdout


def test_password_roundtrip_sandboxed(tmp_path, monkeypatch):
    cfg = tmp_path / "cfg"
    monkeypatch.setenv("ZOTH_LOCK_DIR", str(cfg))
    mod = _load({"ZOTH_LOCK_DIR": str(cfg)})
    assert mod.password_is_set() is False
    assert mod.verify_password("whatever") is False
    with pytest.raises(ValueError):
        mod.save_record("abc")  # below MIN_PASSWORD
    mod.save_record("correct horse 42")
    assert oct(mod.HASH_PATH.stat().st_mode & 0o777) == "0o600"
    rec = json.loads(mod.HASH_PATH.read_text())
    assert rec["kdf"] == "scrypt" and rec["n"] == 2**14
    assert mod.password_is_set() is True
    assert mod.verify_password("correct horse 42") is True
    assert mod.verify_password("wrong password") is False


def test_ip_gate_matrix(monkeypatch, tmp_path):
    monkeypatch.setenv("ZOTH_LOCK_DIR", str(tmp_path / "cfg"))
    mod = _load()
    assert mod._is_tailscale_or_local_ip("127.0.0.1") is True
    assert mod._is_tailscale_or_local_ip("127.9.9.9") is True
    assert mod._is_tailscale_or_local_ip("100.64.0.1") is True
    assert mod._is_tailscale_or_local_ip("100.127.255.254") is True
    assert mod._is_tailscale_or_local_ip("8.8.8.8") is False
    assert mod._is_tailscale_or_local_ip("192.168.1.1") is False
    assert mod._is_tailscale_or_local_ip("::1") is True
    assert mod._is_tailscale_or_local_ip("not-an-ip") is False
    assert mod._is_tailscale_or_local_ip("") is False


class _StubSentry:
    armed = True
    last_motion_pct = 0.0
    triggered_count = 0

    def is_lock_engaged(self):
        return False


def _serve(mod, port):
    srv = mod.TailscaleLiveSentryServer(_StubSentry(), port=port)
    assert srv.start() is True
    return srv


def _get(port, path, origin=None):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}")
    if origin:
        req.add_header("Origin", origin)
    with urllib.request.urlopen(req, timeout=5) as r:
        return r.status, dict(r.headers), r.read()


def test_ephemeral_http_proof_headers_and_routes(monkeypatch, tmp_path):
    monkeypatch.setenv("ZOTH_LOCK_DIR", str(tmp_path / "cfg"))
    monkeypatch.setenv("ZOTH_SENTRY_DIR", str(tmp_path / "caps"))
    mod = _load()
    srv = _serve(mod, PROOF_PORT)
    try:
        status, headers, body = _get(PROOF_PORT, "/api/status")
        assert status == 200
        payload = json.loads(body.decode())
        assert payload["ok"] is True and payload["armed"] is True
        assert headers.get("X-Content-Type-Options") == "nosniff"
        assert "frame-ancestors 'self'" in headers.get("Content-Security-Policy", "")
        assert headers.get("Referrer-Policy") == "no-referrer"
        assert "X-Frame-Options" not in headers

        s2, h2, b2 = _get(PROOF_PORT, "/")
        assert s2 == 200 and b"ZOTH SENTRY" in b2
        assert h2.get("X-Content-Type-Options") == "nosniff"

        try:
            _get(PROOF_PORT, "/no-such-route-xyz")
            raise AssertionError("missing route must 404")
        except urllib.error.HTTPError as e:
            assert e.code == 404
            assert e.headers.get("X-Content-Type-Options") == "nosniff"

        req = urllib.request.Request(
            f"http://127.0.0.1:{PROOF_PORT}/api/disarm", data=b"", method="POST")
        with urllib.request.urlopen(req, timeout=5) as r:
            assert json.loads(r.read().decode())["armed"] is False
    finally:
        srv.stop()
