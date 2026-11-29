"""#098 zoth-agent-app: main-process guard tests (fully stubbed electron)."""

from pathlib import Path
import subprocess

APP_DIR = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "includes.chroot"
    / "opt"
    / "zoth-agent-app"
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
    assert "ok trigger-agent allowlist + no-shell" in res.stdout
    assert "ok prompt-agent validation" in res.stdout
    assert "ok checkProcesses exact-comm" in res.stdout


def test_no_shell_string_execution_apis():
    lines = (APP_DIR / "main.js").read_text(encoding="utf-8").splitlines()
    code = "\n".join(line.split("//", 1)[0] for line in lines)
    for banned in ("exec(", "execSync(", "nohup ", "pkill -f", "--no-sandbox"):
        assert banned not in code, f"banned pattern present in code: {banned}"
    assert "webSecurity: true" in code
    assert "execFile('pkill', ['-x'" in code


def test_renderer_has_csp_and_no_inline_handlers():
    html = (APP_DIR / "index.html").read_text(encoding="utf-8")
    app_js = (APP_DIR / "app.js").read_text(encoding="utf-8")
    assert "Content-Security-Policy" in html
    assert "onclick=" not in html
    assert ".innerHTML = `" not in app_js
    assert "innerHTML = ''" not in app_js or "createTextNode" in app_js
