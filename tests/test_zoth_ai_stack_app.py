"""#099 zoth-ai-stack-app: main-process guard tests (fully stubbed electron)."""

from pathlib import Path
import subprocess

APP_DIR = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "includes.chroot"
    / "opt"
    / "zoth-ai-stack-app"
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
    assert "ok launch-ai-tool allowlist + no-shell" in res.stdout
    assert "ok install-ai-tool catalog-pinned" in res.stdout
    assert "ok get-ai-tools which-probe + projection" in res.stdout


def test_no_shell_string_execution_apis():
    lines = (APP_DIR / "main.js").read_text(encoding="utf-8").splitlines()
    code = "\n".join(line.split("//", 1)[0] for line in lines)
    for banned in ("exec(", "execSync(", "nohup ", "| bash", "| sh", "--no-sandbox"):
        assert banned not in code, f"banned pattern present in code: {banned}"
    assert "webSecurity: true" in code
    assert "TOOL_BY_ID.get(id)" in code


def test_renderer_has_csp_and_no_inline_handlers():
    html = (APP_DIR / "index.html").read_text(encoding="utf-8")
    app_js = (APP_DIR / "app.js").read_text(encoding="utf-8")
    assert "Content-Security-Policy" in html
    assert "onclick=" not in html
    assert "${t." not in app_js
    assert "launch-ai-tool', btn.dataset.toolId" in app_js
