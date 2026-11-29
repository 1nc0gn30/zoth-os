"""#114 zoth-desktop-pet: main-process guard tests (fully stubbed electron)."""

from pathlib import Path
import subprocess

APP_DIR = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "includes.chroot"
    / "opt"
    / "zoth-desktop-pet"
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
    assert "ok launch-app pinned, no fallback" in res.stdout
    assert "ok input validation gates" in res.stdout
    assert "ok spell allowlist intact" in res.stdout


def test_no_shell_string_interpolation():
    lines = (APP_DIR / "main.js").read_text(encoding="utf-8").splitlines()
    code = "\n".join(line.split("//", 1)[0] for line in lines)
    for banned in ("nohup ${appName}", "nohup ${toolId}", "${toolId}", "--no-sandbox", "disable-gpu-sandbox"):
        assert banned not in code, f"banned pattern present in code: {banned}"
    # The surviving `nohup ${cmd}` is catalog-pinned (Object.hasOwn gate above it).
    assert "webSecurity: true" in code
    assert "Object.hasOwn(apps, appName)" in code
    assert "ALLOWED_SPELLS" in code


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
    assert "escapeHtml(" in app_js
    assert "safeColor(" in app_js
