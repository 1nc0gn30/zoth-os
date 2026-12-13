"""Unit tests for zoth-disk-guard CLI and zoth-vps disk mirror parity."""

from __future__ import annotations

import json
import os
import subprocess
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BIN_DIR = REPO_ROOT / "config" / "includes.chroot" / "usr" / "local" / "bin"
REPO_GUARD = BIN_DIR / "zoth-disk-guard"
LOCAL_GUARD = Path("/home/zoth/.local/bin/zoth-disk-guard")
REPO_VPS = BIN_DIR / "zoth-vps"
LOCAL_VPS = Path("/home/zoth/.local/bin/zoth-vps")


def _load_guard():
    loader = SourceFileLoader("zoth_disk_guard_mod", str(REPO_GUARD))
    spec = spec_from_loader(loader.name, loader)
    assert spec is not None
    mod = module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def _write_file(path: Path, payload: bytes = b"x" * 2048) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return path


def _make_fake_proc(proc_root: Path, entries: dict[int, list[str]]) -> Path:
    proc_root.mkdir(parents=True, exist_ok=True)
    for pid, argv in entries.items():
        pdir = proc_root / str(pid)
        pdir.mkdir(parents=True, exist_ok=True)
        (pdir / "cmdline").write_bytes(b"\x00".join(a.encode("utf-8") for a in argv) + b"\x00")
    return proc_root


def _build_mock_env(tmp_path: Path) -> tuple[Path, Path]:
    home = tmp_path / "home"
    tmp_dir = tmp_path / "tmp"
    home.mkdir(parents=True, exist_ok=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)

    # Pure regenerable caches
    _write_file(tmp_dir / "scoped_dirABC123" / "blob.bin", b"c" * 4096)
    _write_file(tmp_dir / "google-chrome-headless-99" / "lock.dat", b"c" * 2048)
    _write_file(home / ".cache" / "google-chrome-headless" / "Cache" / "f_001", b"c" * 4096)
    _write_file(home / ".npm" / "_cacache" / "content-v2" / "sha512" / "obj", b"n" * 4096)
    _write_file(home / ".cache" / "uv" / "archive-v0" / "wheel.whl", b"u" * 4096)
    _write_file(home / ".cache" / "pip" / "http" / "entry", b"p" * 4096)
    _write_file(home / ".cache" / "go-build" / "00" / "artifact", b"g" * 4096)
    _write_file(home / ".cache" / "node-gyp" / "26.0.0" / "header.h", b"h" * 2048)
    _write_file(home / ".gradle" / "caches" / "9.6.0" / "transforms" / "abc" / "classes.dex", b"d" * 8192)

    # Finished Unity project (has fresh APK in vr-release-pack/apks)
    fin_proj = home / "finished-game-vr"
    _write_file(fin_proj / "ProjectSettings" / "ProjectVersion.txt", b"m_EditorVersion: 6000.6.11f1\n")
    _write_file(fin_proj / "Assets" / "Player.cs", b"public class Player {}\n")
    _write_file(fin_proj / "Library" / "Bee" / "artifacts" / "build.o", b"b" * 16384)
    _write_file(fin_proj / "Temp" / "StagingArea" / "scratch.tmp", b"t" * 8192)
    _write_file(home / "vr-release-pack" / "apks" / "FinishedGameVR.apk", b"PK\x03\x04" + b"a" * 4096)

    # Unfinished Unity project (NO fresh APK -> must NEVER be cleaned)
    unfin_proj = home / "unfinished-game-vr"
    _write_file(unfin_proj / "ProjectSettings" / "ProjectVersion.txt", b"m_EditorVersion: 6000.6.11f1\n")
    _write_file(unfin_proj / "Assets" / "World.cs", b"public class World {}\n")
    _write_file(unfin_proj / "Library" / "Bee" / "artifacts" / "partial.o", b"u" * 8192)
    _write_file(unfin_proj / "Temp" / "work.tmp", b"w" * 4096)

    # Protected user artifacts that must NEVER be touched
    _write_file(home / "models" / "qwen.gguf", b"GGUF" + b"m" * 4096)
    _write_file(home / "isos" / "zothos.iso", b"ISO0" + b"i" * 4096)
    _write_file(home / "keys" / "release.jks", b"JKS0" + b"k" * 2048)

    return home, tmp_dir


def test_mirror_parity_and_hygiene():
    assert REPO_GUARD.is_file()
    assert os.access(REPO_GUARD, os.X_OK)
    if LOCAL_GUARD.is_file():
        assert REPO_GUARD.read_bytes() == LOCAL_GUARD.read_bytes()
        assert os.access(LOCAL_GUARD, os.X_OK)

    src = REPO_GUARD.read_text(encoding="utf-8")
    assert "except:" not in src

    assert REPO_VPS.is_file()
    assert os.access(REPO_VPS, os.X_OK)
    if LOCAL_VPS.is_file():
        assert REPO_VPS.read_bytes() == LOCAL_VPS.read_bytes()
        assert os.access(LOCAL_VPS, os.X_OK)

    check = subprocess.run(["bash", "-n", str(REPO_VPS)], capture_output=True, text=True)
    assert check.returncode == 0, check.stderr
    help_out = subprocess.check_output([str(REPO_VPS), "--help"], text=True)
    assert "zoth-vps disk" in help_out


def test_detect_active_processes_markers(tmp_path):
    mod = _load_guard()
    proc_root = _make_fake_proc(
        tmp_path / "proc",
        {
            1001: ["/opt/Unity/Hub/Editor/6000.6.11f1/Editor/Unity", "-batchmode", "-projectPath", "/tmp/echo-forge-vr"],
            1002: ["/opt/Unity/Editor/Data/Tools/BuildPipeline/bee_backend", "--ipc"],
            1003: ["/usr/bin/clang++", "-I/tmp/echo-forge-vr/Library/Bee/artifacts/Android/il2cppOutput/cpp"],
            1004: ["/usr/bin/java", "-cp", "gradle-launcher.jar", "org.gradle.launcher.daemon.bootstrap.GradleDaemon"],
            1005: ["/opt/google/chrome/google-chrome-headless", "--headless", "--user-data-dir=/tmp/scoped_dirXYZ"],
            1006: ["npm", "install"],
            1007: ["uv", "sync"],
            1008: ["pip3", "install", "pytest"],
            1009: ["go", "build", "./..."],
            1010: ["node", "/usr/lib/node_modules/node-gyp/bin/node-gyp.js", "rebuild"],
        },
    )
    guards = mod.detect_active_processes(proc_root)
    assert guards["unity"] is True
    assert guards["gradle"] is True
    assert guards["chrome"] is True
    assert guards["npm"] is True
    assert guards["uv"] is True
    assert guards["pip"] is True
    assert guards["go"] is True
    assert guards["node_gyp"] is True
    assert any("echo-forge-vr" in p for p in guards["activeUnityProjects"])
    assert any("scoped_dirXYZ" in p for p in guards["activeChromeDirs"])


def test_active_unity_skips_unity_and_gradle_caches(tmp_path):
    mod = _load_guard()
    for marker_argv in (
        ["/opt/Unity/Editor/Unity", "-batchmode", "-projectPath", str(tmp_path / "home" / "finished-game-vr")],
        ["/opt/Unity/Tools/bee_backend", "--ipc"],
        ["/opt/Unity/il2cpp/il2cpp", "--convert-to-cpp"],
    ):
        case_dir = tmp_path / f"case_{marker_argv[0].split('/')[-1]}"
        home, tmp_dir = _build_mock_env(case_dir)
        proc_root = _make_fake_proc(case_dir / "proc", {2001: marker_argv})

        res = mod.run_disk_guard(mode="clean-safe", home_dir=home, tmp_dir=tmp_dir, proc_root=proc_root)
        assert res["activeGuards"]["unity"] is True

        # Active Unity guard MUST preserve Unity Library/Bee, Temp, and Gradle transforms
        assert (home / "finished-game-vr" / "Library" / "Bee" / "artifacts" / "build.o").is_file()
        assert (home / "finished-game-vr" / "Temp" / "StagingArea" / "scratch.tmp").is_file()
        assert (home / ".gradle" / "caches" / "9.6.0" / "transforms" / "abc" / "classes.dex").is_file()

        # Unguarded pure cache (npm) can still be cleaned
        assert not (home / ".npm" / "_cacache").exists()


def test_active_gradle_and_chrome_guards_skip_their_caches(tmp_path):
    mod = _load_guard()
    home, tmp_dir = _build_mock_env(tmp_path)
    proc_root = _make_fake_proc(
        tmp_path / "proc",
        {
            3001: ["java", "org.gradle.launcher.daemon.bootstrap.GradleDaemon"],
            3002: ["/usr/bin/google-chrome-headless", "--headless", f"--user-data-dir={tmp_dir / 'scoped_dirABC123'}"],
        },
    )

    res = mod.run_disk_guard(mode="clean-safe", home_dir=home, tmp_dir=tmp_dir, proc_root=proc_root)
    assert res["activeGuards"]["gradle"] is True
    assert res["activeGuards"]["chrome"] is True

    # Gradle & Unity caches untouched
    assert (home / ".gradle" / "caches" / "9.6.0" / "transforms" / "abc" / "classes.dex").is_file()
    assert (home / "finished-game-vr" / "Library" / "Bee" / "artifacts" / "build.o").is_file()

    # Chrome scoped_dir & headless cache untouched
    assert (tmp_dir / "scoped_dirABC123" / "blob.bin").is_file()
    assert (tmp_dir / "google-chrome-headless-99" / "lock.dat").is_file()
    assert (home / ".cache" / "google-chrome-headless" / "Cache" / "f_001").is_file()


def test_dry_run_never_deletes_anything(tmp_path):
    mod = _load_guard()
    home, tmp_dir = _build_mock_env(tmp_path)
    empty_proc = _make_fake_proc(tmp_path / "proc", {})

    res = mod.run_disk_guard(mode="dry-run", home_dir=home, tmp_dir=tmp_dir, proc_root=empty_proc)
    assert res["mode"] == "dry-run"
    assert res["summary"]["reclaimableBytes"] > 0
    assert res["summary"]["deletedBytes"] == 0
    assert any(a["action"] == "would_delete" for a in res["actions"])

    # Every single cache file MUST still exist on disk
    assert (tmp_dir / "scoped_dirABC123" / "blob.bin").is_file()
    assert (home / ".cache" / "google-chrome-headless" / "Cache" / "f_001").is_file()
    assert (home / ".npm" / "_cacache" / "content-v2" / "sha512" / "obj").is_file()
    assert (home / ".gradle" / "caches" / "9.6.0" / "transforms" / "abc" / "classes.dex").is_file()
    assert (home / "finished-game-vr" / "Library" / "Bee" / "artifacts" / "build.o").is_file()


def test_clean_safe_removes_pure_caches_and_protects_user_artifacts(tmp_path):
    mod = _load_guard()
    home, tmp_dir = _build_mock_env(tmp_path)
    empty_proc = _make_fake_proc(tmp_path / "proc", {})

    # Drop a protected .gguf inside pip cache -> must refuse cleaning pip cache!
    _write_file(home / ".cache" / "pip" / "precious.gguf", b"GGUF" + b"z" * 1024)

    # Create a symlinked cache dir pointing to a user directory -> must refuse symlink!
    user_target = home / "important_user_data"
    _write_file(user_target / "notes.txt", b"do not delete")
    go_cache = home / ".cache" / "go-build"
    for p in sorted(go_cache.rglob("*"), reverse=True):
        p.unlink() if p.is_file() else p.rmdir()
    go_cache.rmdir()
    go_cache.symlink_to(user_target)

    res = mod.run_disk_guard(mode="clean-safe", home_dir=home, tmp_dir=tmp_dir, proc_root=empty_proc)
    assert res["summary"]["deletedBytes"] > 0

    # Pure regenerable caches cleaned
    assert not (tmp_dir / "scoped_dirABC123").exists()
    assert not (tmp_dir / "google-chrome-headless-99").exists()
    assert not (home / ".cache" / "google-chrome-headless").exists()
    assert not (home / ".npm" / "_cacache").exists()
    assert not (home / ".cache" / "uv").exists()
    assert not (home / ".cache" / "node-gyp").exists()
    assert not (home / ".gradle" / "caches" / "9.6.0" / "transforms").exists()
    assert not (home / "finished-game-vr" / "Library" / "Bee").exists()
    assert not (home / "finished-game-vr" / "Temp").exists()

    # Unfinished Unity project (no fresh APK) MUST remain untouched
    assert (home / "unfinished-game-vr" / "Library" / "Bee" / "artifacts" / "partial.o").is_file()
    assert (home / "unfinished-game-vr" / "Temp" / "work.tmp").is_file()

    # Refused protected artifact & symlink targets MUST remain untouched
    assert (home / ".cache" / "pip" / "precious.gguf").is_file()
    assert (user_target / "notes.txt").is_file()
    assert go_cache.is_symlink()

    # Source code, APKs, models, ISOs, keystores MUST remain untouched
    assert (home / "finished-game-vr" / "Assets" / "Player.cs").is_file()
    assert (home / "vr-release-pack" / "apks" / "FinishedGameVR.apk").is_file()
    assert (home / "models" / "qwen.gguf").is_file()
    assert (home / "isos" / "zothos.iso").is_file()
    assert (home / "keys" / "release.jks").is_file()


def test_cli_subprocess_modes_and_json_schema(tmp_path):
    home, tmp_dir = _build_mock_env(tmp_path)
    empty_proc = _make_fake_proc(tmp_path / "proc", {})

    for flag in ("--report", "--dry-run"):
        out = subprocess.check_output(
            [
                str(LOCAL_GUARD),
                flag,
                "--json",
                "--home",
                str(home),
                "--tmp",
                str(tmp_dir),
                "--proc-root",
                str(empty_proc),
            ],
            text=True,
        )
        data = json.loads(out)
        assert data["ok"] is True
        assert data["mode"] == flag.lstrip("-")
        assert len(data["mounts"]) == 3
        assert "ram" in data["memory"] and "swap" in data["memory"]
        assert "activeGuards" in data
        assert data["summary"]["deletedBytes"] == 0
        assert data["summary"]["reclaimableBytes"] > 0


def test_memory_and_absent_mount_inspection(tmp_path):
    mod = _load_guard()
    fake_mem = tmp_path / "meminfo"
    fake_mem.write_text(
        "MemTotal:       32768000 kB\n"
        "MemFree:         4096000 kB\n"
        "MemAvailable:   16384000 kB\n"
        "SwapTotal:       8192000 kB\n"
        "SwapFree:        6144000 kB\n",
        encoding="utf-8",
    )
    mem = mod.inspect_memory(fake_mem)
    assert mem["ram"]["totalMb"] == 32000
    assert mem["ram"]["availMb"] == 16000
    assert mem["ram"]["usedMb"] == 16000
    assert mem["swap"]["usedMb"] == 2000
    assert mem["swap"]["usedPct"] == 25.0

    mounts = mod.inspect_mounts(("/", str(tmp_path / "does-not-exist")))
    assert mounts[0]["mounted"] is True
    assert mounts[1]["mounted"] is False
    assert mounts[1]["status"] == "absent"
