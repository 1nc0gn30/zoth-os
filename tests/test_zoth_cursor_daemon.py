"""#112 zoth-cursor-daemon: HTTP guard tests (ephemeral port, live unit untouched)."""

from pathlib import Path
import json
import os
import subprocess
import time
import urllib.request
import urllib.error

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-cursor-daemon"


def _spawn(port):
    env = dict(os.environ)
    env["ZOTH_CURSOR_HTTP_PORT"] = str(port)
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


def test_script_passes_syntax_check():
    res = subprocess.run(["python3", "-m", "py_compile", str(SCRIPT)],
                         capture_output=True, text=True)
    assert res.returncode == 0, res.stderr


def test_live_unit_healthy_and_repo_matches_live():
    res = subprocess.run(["systemctl", "--user", "show", "zoth-cursor-daemon.service",
                          "-p", "Result,ExecMainStatus,ActiveState"],
                         capture_output=True, text=True)
    assert res.returncode == 0
    props = dict(ln.split("=", 1) for ln in res.stdout.splitlines() if "=" in ln)
    assert props.get("Result") == "success", props
    assert props.get("ActiveState") == "active", props
    live = Path("/usr/local/bin/zoth-cursor-daemon").read_bytes()
    repo = (REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-cursor-daemon").read_bytes()
    assert live == repo, "live copy must be synced from repo (sudo install at closeout)"
