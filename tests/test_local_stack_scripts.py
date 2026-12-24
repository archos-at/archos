from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

STACK = Path(__file__).resolve().parents[1] / "scripts" / "local-stack"

needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def _load_redirect(**env: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", "--require", str(STACK / "workos-redirect.cjs"), "-e", "console.log('loaded')"],
        env={"PATH": os.environ["PATH"], "LOCAL_STACK_WORKOS_ORIGIN": "http://127.0.0.1:4010", **env},
        capture_output=True,
        text=True,
        check=False,
    )


@needs_node
def test_the_workos_redirect_refuses_a_production_process_outside_the_local_stack():
    result = _load_redirect(NODE_ENV="production")
    assert result.returncode != 0
    assert "refusing to load with NODE_ENV=production" in result.stderr


@needs_node
def test_the_workos_redirect_loads_in_the_local_stacks_production_ui():
    result = _load_redirect(NODE_ENV="production", LOCAL_STACK_UI_MODE="production")
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "loaded"


def test_explore_refuses_a_stack_whose_ui_is_next_dev(tmp_path):
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "ui-mode").write_text("dev\n")
    result = subprocess.run(
        ["bash", str(STACK / "local-stack.sh"), "explore", "/app/memory"],
        env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "LOCAL_STACK_DIR": str(tmp_path)},
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "explore needs the production UI" in result.stderr


@pytest.mark.skipif(
    any(Path("/opt/pw-browsers").glob("chromium-*/chrome-linux*/chrome")),
    reason="this machine's own Chromium in /opt/pw-browsers comes before HOME's",
)
def test_explore_hands_bombadil_playwrights_arm64_chromium(tmp_path):
    chrome = tmp_path / ".cache" / "ms-playwright" / "chromium-1" / "chrome-linux-arm64" / "chrome"
    chrome.parent.mkdir(parents=True)
    chrome.write_text("#!/bin/sh\n")
    chrome.chmod(0o755)
    bombadil = tmp_path / "bombadil"
    bombadil.write_text('#!/bin/sh\nprintf %s "$CHROME"\n')
    bombadil.chmod(0o755)
    result = subprocess.run(
        ["bash", str(STACK / "explore.sh"), "/app/projects"],
        env={
            "PATH": os.environ["PATH"],
            "HOME": str(tmp_path),
            "BOMBADIL_BIN": str(bombadil),
            "LOCAL_STACK_UI_ORIGIN": "http://127.0.0.1:3311",
            "LOCAL_STACK_COOKIE": "session",
            "LOCAL_STACK_EXPLORE_DIR": str(tmp_path / "explore"),
        },
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout == str(chrome)


def test_up_refuses_a_running_ui_in_the_other_mode(tmp_path):
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "ui-mode").write_text("dev\n")
    (tmp_path / "run" / "gateway.pid").write_text(f"{os.getpid()}\n")
    result = subprocess.run(
        ["bash", str(STACK / "local-stack.sh"), "up"],
        env={
            "PATH": os.environ["PATH"],
            "HOME": str(tmp_path),
            "LOCAL_STACK_DIR": str(tmp_path),
            "LOCAL_STACK_UI_MODE": "production",
        },
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "the running UI is in dev mode, not production" in result.stderr


def _stack(*args: str, tmp_path: Path, **env: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["bash", str(STACK / "local-stack.sh"), *args],
        env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "LOCAL_STACK_DIR": str(tmp_path), **env},
        capture_output=True,
        text=True,
        check=False,
    )


def test_the_stack_refuses_a_jobs_setting_it_does_not_know(tmp_path):
    result = _stack("status", tmp_path=tmp_path, LOCAL_STACK_JOBS="yes")
    assert result.returncode != 0
    assert "LOCAL_STACK_JOBS is 'yes'; it takes true or false" in result.stderr


def test_up_refuses_jobs_beside_a_running_ui_that_holds_no_engine(tmp_path):
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "ui-mode").write_text("dev\n")
    (tmp_path / "run" / "gateway.pid").write_text(f"{os.getpid()}\n")
    result = _stack("up", tmp_path=tmp_path, LOCAL_STACK_JOBS="true")
    assert result.returncode != 0
    assert "the running UI was started with another engine than this up has, or with none" in result.stderr
    assert "LOCAL_STACK_JOBS=true task local:up" in result.stderr


def _ui_env(tmp_path: Path, **env: str) -> dict[str, str]:
    result = _stack("ui-env", "env", tmp_path=tmp_path, LOCAL_STACK_UI_DIR=str(tmp_path), **env)
    assert result.returncode == 0, result.stderr
    return dict(line.split("=", 1) for line in result.stdout.splitlines() if "=" in line)


def test_the_ui_dials_the_stacks_own_engine_with_its_token_when_jobs_run(tmp_path):
    (tmp_path / "run").mkdir()
    (tmp_path / "run" / "engine.token").write_text("eyJ.local.token\n")
    env = _ui_env(
        tmp_path, LOCAL_STACK_JOBS="true", LOCAL_STACK_ENGINE_PORT="57177", LOCAL_STACK_ENGINE_API_PORT="58988"
    )
    assert env["HATCHET_CLIENT_TOKEN"] == "eyJ.local.token"
    assert env["HATCHET_CLIENT_HOST_PORT"] == "127.0.0.1:57177"
    assert env["HATCHET_CLIENT_API_URL"] == env["HATCHET_CLIENT_SERVER_URL"] == "http://127.0.0.1:58988"
    assert env["HATCHET_CLIENT_TLS_STRATEGY"] == "none"
    assert "HATCHET_CLIENT_TOKEN" not in _ui_env(tmp_path, LOCAL_STACK_JOBS="false")


def _backend_llm_key(**env: str) -> str:
    result = subprocess.run(
        ["bash", "-c", f'. "{STACK / "defaults.sh"}" && printf %s "$LOCAL_STACK_BACKEND_LLM_KEY"'],
        env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], **env},
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout


def test_the_backend_starts_on_a_placeholder_key_when_the_shell_has_none():
    assert _backend_llm_key() == "local-stack-no-llm-key"
    assert _backend_llm_key(OPENROUTER_API_KEY="") == "local-stack-no-llm-key"


def test_the_backend_takes_the_shells_key_before_the_placeholder():
    assert _backend_llm_key(OPENROUTER_API_KEY="sk-real") == "sk-real"
    assert _backend_llm_key(OPENROUTER_KEY="sk-other") == "sk-other"
    assert _backend_llm_key(OPENROUTER_API_KEY="sk-real", OPENROUTER_KEY="sk-other") == "sk-real"


UI_DIR = STACK.parents[1] / "apps" / "workspace"
needs_ui_modules = pytest.mark.skipif(
    shutil.which("node") is None or not (UI_DIR / "node_modules" / "iron-session").is_dir(),
    reason="node or the workspace's node_modules is missing",
)


@needs_ui_modules
def test_a_minted_session_is_one_authkit_reads_as_a_user_access_token(tmp_path):
    env = {
        "PATH": os.environ["PATH"],
        "LOCAL_STACK_DIR": str(tmp_path),
        "LOCAL_STACK_UI_DIR": str(UI_DIR),
        "LOCAL_STACK_WORKOS_PORT": "4010",
        "WORKOS_CLIENT_ID": "client_local_stack",
        "WORKOS_COOKIE_PASSWORD": "local-stack-cookie-password-0123456789",  # pragma: allowlist secret
    }
    sealed = subprocess.run(
        ["node", str(STACK / "fake-workos.mjs"), "mint", "anna"], env=env, capture_output=True, text=True, check=True
    ).stdout.strip()
    claims = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            "import { createRequire } from 'node:module';"
            f"const require = createRequire({str(UI_DIR / 'package.json')!r});"
            "const { unsealData } = require('iron-session');"
            "const data = await unsealData(process.argv[1], { password: process.env.WORKOS_COOKIE_PASSWORD });"
            "const payload = data.accessToken.split('.')[1];"
            "console.log(Buffer.from(payload, 'base64url').toString());",
            sealed,
        ],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    payload = json.loads(claims)
    assert isinstance(payload["sid"], str)
    assert isinstance(payload["auth_time"], int)
    assert "sub_type" not in payload


def test_previews_drops_a_dev_build_of_another_commit_and_keeps_its_own(tmp_path):
    ui = tmp_path / "ui"
    build = ui / ".next" / "dev"
    build.mkdir(parents=True)
    (ui / "node_modules" / "next").mkdir(parents=True)
    (ui / "next.config.ts").write_text("agentUpgrade: false")
    (ui / "scripts").mkdir()
    (ui / "scripts" / "check-install.mjs").touch()
    compiled = build / "compiled.js"
    compiled.write_text("")
    (build / "checkout").write_text("another commit\n")

    def previews() -> None:
        subprocess.run(
            ["bash", str(STACK / "local-stack.sh"), "previews"],
            env={
                "PATH": os.environ["PATH"],
                "HOME": str(tmp_path),
                "LOCAL_STACK_DIR": str(tmp_path / "stack"),
                "LOCAL_STACK_UI_DIR": str(ui),
                "LOCAL_STACK_PREVIEW_PORT": "3399",
            },
            capture_output=True,
            text=True,
            check=False,
        )

    previews()
    assert not compiled.exists()
    compiled.write_text("")
    previews()
    assert compiled.exists()
