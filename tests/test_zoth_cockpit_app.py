"""#110 zoth-cockpit-app: main-process guard tests (fully stubbed electron)."""

from pathlib import Path
import subprocess

APP_DIR = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "includes.chroot"
    / "opt"
    / "zoth-cockpit-app"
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
    assert "ok launch-tool pinned, no fallback" in res.stdout
    assert "ok kill-process protection gate" in res.stdout
    assert "ok dispatch-agent-prompt validation" in res.stdout
    assert "ok switch-reality-mode gate" in res.stdout


def test_no_shell_string_execution_apis():
    text = (APP_DIR / "main.js").read_text(encoding="utf-8")
    lines = text.splitlines()
    code = "\n".join(line.split("//", 1)[0] for line in lines)
    # exec/execSync remain for CATALOG-fixed commands (nohup/journalctl/pipe
    # chains); what must never happen is renderer-controlled interpolation.
    for banned in ("nohup ${toolId}", "${toolId}", "--no-sandbox", "disable-gpu-sandbox"):
        assert banned not in code, f"banned pattern present in code: {banned}"
    assert "webSecurity: true" in code
    assert "isProtectedPid(pid)" in code
    assert "Object.hasOwn(toolMap, toolId)" in code
    assert "PROTECTED_COMMS" in code


def test_renderer_has_csp_and_delegation():
    html = (APP_DIR / "index.html").read_text(encoding="utf-8")
    app_js = (APP_DIR / "app.js").read_text(encoding="utf-8")
    assert "Content-Security-Policy" in html
    assert "script-src 'self'" in html
    assert "onclick=" not in html
    assert "onerror=" not in html
    assert "onclick=" not in app_js
    assert "onerror=" not in app_js
    assert "addEventListener('click'" in app_js
    # dynamic strings reach the DOM escaped or as text
    assert "escapeHtml(" in app_js
    assert "createTextNode" in app_js or "textContent" in app_js
