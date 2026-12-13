"""#112 zoth-cursor-daemon: HTTP guard tests (ephemeral port, live unit untouched)."""

from pathlib import Path
import json
import os
import subprocess
import time
import urllib.request
import urllib.error

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-cursor-daemon"
LIVE_SCRIPT = Path("/usr/local/bin/zoth-cursor-daemon")


def _spawn(port, headless=False):
    env = dict(os.environ)
    env["ZOTH_CURSOR_HTTP_PORT"] = str(port)
    if headless:
        for k in ("DISPLAY", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS"):
            env.pop(k, None)
    proc = subprocess.Popen(
        ["python3", str(SCRIPT)], env=env,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=0.5) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.25)
    return proc


def _get(port, headers=None):
    import http.client
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.putrequest("GET", "/", skip_host=True)
    for k, v in (headers or {}).items():
        conn.putheader(k, v)
    conn.endheaders()
    resp = conn.getresponse()
    out = (resp.status, dict(resp.getheaders()), resp.read())
    conn.close()
    return out


def test_daemon_http_guards():
    proc = _spawn(19691)
    try:
        code, headers, body = _get(19691, {"Host": "127.0.0.1:19691"})
        assert code == 200
        data = json.loads(body.decode())
        assert data["service"] == "zoth-cursor-daemon"
        assert data["version"] == "1.0.0"
        assert isinstance(data["x"], int) and isinstance(data["y"], int)
        assert headers.get("X-Content-Type-Options") == "nosniff"
        assert headers.get("Referrer-Policy") == "no-referrer"
        assert "Python" not in headers.get("Server", "")
        code, _, _ = _get(19691, {"Host": "evil.example.com"})
        assert code == 403
        _, headers, _ = _get(19691, {"Host": "127.0.0.1", "Origin": "http://127.0.0.1:3000"})
        assert headers.get("Access-Control-Allow-Origin") == "http://127.0.0.1:3000"
        _, headers, _ = _get(19691, {"Host": "127.0.0.1", "Origin": "https://evil.example.com"})
        assert "Access-Control-Allow-Origin" not in headers
    finally:
        proc.terminate()
        proc.wait(timeout=5)


def test_daemon_http_guards_headless():
    """HTTP guards must stay healthy even without X11 DISPLAY / Wayland / KWin D-Bus."""
    proc = _spawn(19692, headless=True)
    try:
        code, headers, body = _get(19692, {"Host": "127.0.0.1:19692"})
        assert code == 200
        data = json.loads(body.decode())
        assert data["service"] == "zoth-cursor-daemon"
        assert headers.get("X-Content-Type-Options") == "nosniff"
        code, _, _ = _get(19692, {"Host": "evil.example.com"})
        assert code == 403
    finally:
        proc.terminate()
        proc.wait(timeout=5)


def test_script_passes_syntax_check():
    res = subprocess.run(["python3", "-m", "py_compile", str(SCRIPT)],
                         capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


@pytest.mark.skipif(not LIVE_SCRIPT.is_file(), reason="no live zoth-cursor-daemon installed on this host")
def test_live_unit_healthy_and_repo_matches_live():
    res = subprocess.run(["systemctl", "--user", "show", "zoth-cursor-daemon.service",
                          "-p", "Result,ExecMainStatus,ActiveState"],
                         capture_output=True, text=True)
    if res.returncode != 0:
        pytest.skip(f"no user systemd session available on this host: {res.stderr.strip()}")
    props = dict(ln.split("=", 1) for ln in res.stdout.splitlines() if "=" in ln)
    assert props.get("Result") == "success", props
    assert props.get("ActiveState") == "active", props
    live = LIVE_SCRIPT.read_bytes()
    repo = SCRIPT.read_bytes()
    if live != repo and str(REPO).startswith("/mnt/zoth-dev"):
        pytest.skip("staging sandbox (/mnt/zoth-dev): promote to /usr/local/bin/zoth-cursor-daemon via sudo install at closeout")
    assert live == repo, "live copy must be synced from repo (sudo install at closeout)"
