"""#118 zoth-feedback: main-process guard tests (fully stubbed electron)."""

from pathlib import Path
import subprocess

APP_DIR = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "includes.chroot"
    / "opt"
    / "zoth-feedback"
)


def test_main_js_guard_suite_passes():
    res = subprocess.run(
        ["node", "tests/test_main_guards.js"],
        capture_output=True,
        text=True,
        check=False,
        cwd=str(APP_DIR),
    )
    assert res.returncode == 0, f"guard suite failed:\n{res.stdout}\n{res.stderr}"
    assert "ok feedback capped + spooled, no shell" in res.stdout
    assert "ok webhook https-only, no-shell argv" in res.stdout


def test_no_shell_string_execution():
    lines = (APP_DIR / "main.js").read_text(encoding="utf-8").splitlines()
    code = "\n".join(line.split("//", 1)[0] for line in lines)
    for banned in ("nohup ", "curl -s -X POST", "--no-sandbox", "${url}"):
        assert banned not in code, f"banned pattern present in code: {banned}"
    assert "execFile('curl'" in code
    assert "parsed.protocol === 'https:'" in code
    assert "webSecurity: true" in code


def test_renderer_calls_bridge_and_has_csp():
    html = (APP_DIR / "index.html").read_text(encoding="utf-8")
    app_js = (APP_DIR / "feedback.js").read_text(encoding="utf-8")
    assert "Content-Security-Policy" in html
    assert "script-src 'self'" in html
    assert "window.require" not in html
    assert "if (window.require)" not in app_js
    assert "zothIpc" in app_js
    assert "onclick=" not in html
