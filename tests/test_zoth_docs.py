"""#115 zoth-docs: main-process guard tests (fully stubbed electron)."""

from pathlib import Path
import subprocess

APP_DIR = (
    Path(__file__).resolve().parent.parent
    / "config"
    / "includes.chroot"
    / "opt"
    / "zoth-docs"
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
    assert "ok main window locked down (no Node, isolated, sandboxed)" in res.stdout


def test_renderer_has_csp_and_delegation():
    html = (APP_DIR / "index.html").read_text(encoding="utf-8")
    assert "Content-Security-Policy" in html
    assert "script-src 'self'" in html
    assert "onclick=" not in html
    assert (APP_DIR / "codex.js").is_file()
    assert "addEventListener('click'" in (APP_DIR / "codex.js").read_text(encoding="utf-8")
    assert "nodeIntegration" not in html
