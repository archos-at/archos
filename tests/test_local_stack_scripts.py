from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import socket
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

from agent.common.residency import MODEL_BASE_URL_ENVS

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


def _defaults(expression: str, **env: str) -> str:
    result = subprocess.run(
        ["bash", "-euc", f'. "{STACK / "defaults.sh"}"; {expression}'],
        env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], **env},
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


def test_a_checkout_takes_a_place_no_living_checkout_holds(tmp_path):
    places = tmp_path / "local-stack"
    env = {"LOCAL_STACK_PLACES": str(places)}
    settings = 'echo "$LOCAL_STACK_DIR $LOCAL_STACK_UI_PORT"'
    assert _defaults(settings, **env) == f"{places} 3000"

    neighbour = tmp_path / "neighbour"
    neighbour.mkdir()
    places.mkdir()
    (places / "checkout").write_text(f"{neighbour}\n")
    assert _defaults(settings, **env) == f"{places}-1 3010"

    (tmp_path / "local-stack-2").mkdir()
    (tmp_path / "local-stack-2" / "checkout").write_text(f"{STACK.parents[1]}\n")
    assert _defaults(settings, **env) == f"{places}-2 3020"

    (tmp_path / "local-stack-2" / "checkout").unlink()
    neighbour.rmdir()
    assert _defaults(settings, **env) == f"{places} 3000"


def test_a_key_in_the_shell_does_not_reach_a_real_model_by_itself():
    assert _defaults('echo "$LOCAL_STACK_LLM"', OPENROUTER_API_KEY="sk-real") == "fake"  # pragma: allowlist secret


def test_the_stand_in_model_takes_every_model_address_of_the_backend():
    settings = _defaults(
        f'. "{STACK / "services.sh"}"; model_provider_env', UI_URL="", WORKOS_URL="", OPENROUTER_API_KEY="sk-real"
    )
    given = dict(setting.split("=", 1) for setting in settings.split())
    assert set(MODEL_BASE_URL_ENVS) <= set(given)
    assert all(value.startswith("http://127.0.0.1:") for name, value in given.items() if name.endswith("_URL"))
    assert "sk-real" not in settings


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
    (ui / ".next" / "dev-checkout").write_text("another commit\n")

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


def _foreign_migrations(directory: Path, applied: list[tuple[int, str]]) -> str:
    return subprocess.run(
        ["node", str(STACK / "foreign-migrations.mjs"), str(directory)],
        input="".join(f"{when} {digest}\n" for when, digest in applied),
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()


@needs_node
def test_a_database_another_branch_migrated_is_told_apart_from_one_that_is_behind(tmp_path):
    (tmp_path / "meta").mkdir()
    entries = [{"when": when, "tag": f"000{when}_step"} for when in (1, 2, 3)]
    (tmp_path / "meta" / "_journal.json").write_text(json.dumps({"entries": entries}))
    digests = {}
    for entry in entries:
        sql = f"select {entry['when']};"
        (tmp_path / f"{entry['tag']}.sql").write_text(sql)
        digests[entry["when"]] = hashlib.sha256(sql.encode()).hexdigest()

    assert _foreign_migrations(tmp_path, []) == ""
    assert _foreign_migrations(tmp_path, [(1, digests[1]), (2, digests[2])]) == ""
    assert "does not have" in _foreign_migrations(tmp_path, [(1, digests[1]), (9, "other")])
    assert _foreign_migrations(tmp_path, [(1, "edited since")]) == "0001_step was applied with other contents"
    assert _foreign_migrations(tmp_path, [(1, digests[1]), (3, digests[3])]) == "0002_step would never be applied"


def _workos_env(stack: Path, port: int = 4010) -> dict[str, str]:
    return {
        "PATH": os.environ["PATH"],
        "LOCAL_STACK_DIR": str(stack),
        "LOCAL_STACK_UI_DIR": str(UI_DIR),
        "LOCAL_STACK_UI_ORIGIN": "http://localhost:3000",
        "LOCAL_STACK_WORKOS_PORT": str(port),
        "WORKOS_CLIENT_ID": "client_local_stack",
        "WORKOS_COOKIE_PASSWORD": "local-stack-cookie-password-0123456789",  # pragma: allowlist secret
    }


def _flags(stack: Path, *change: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", str(STACK / "fake-workos.mjs"), "flags", *change],
        env=_workos_env(stack),
        capture_output=True,
        text=True,
        check=False,
    )


def _on(result: subprocess.CompletedProcess[str]) -> set[str]:
    assert result.returncode == 0, result.stderr
    return {line.split()[1] for line in result.stdout.splitlines() if line.startswith("on ")}


@needs_ui_modules
def test_flags_change_for_the_next_reader_and_an_unknown_one_is_refused(tmp_path):
    usual = _on(_flags(tmp_path))
    one = sorted(usual)[0]
    assert _on(_flags(tmp_path, f"-{one}")) == usual - {one}
    assert _on(_flags(tmp_path)) == usual - {one}
    everything = _on(_flags(tmp_path, "all"))
    assert everything > usual
    assert _on(_flags(tmp_path, "none")) == set()

    refused = _flags(tmp_path, "+no-such-flag")
    assert refused.returncode != 0
    assert "no-such-flag" in refused.stderr
    assert _on(_flags(tmp_path)) == set()
    assert _on(_flags(tmp_path, "default")) == usual


class _StayHere(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args):
        return None


def _ask(url: str, body: dict[str, str] | None = None) -> tuple[int, str, str]:
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, headers={"content-type": "application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _StayHere)
    try:
        with opener.open(request, timeout=5) as response:
            return response.status, response.headers.get("location", ""), response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, error.headers.get("location", ""), error.read().decode()


@pytest.fixture
def workos(tmp_path):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen(
        ["node", str(STACK / "fake-workos.mjs"), "serve"],
        env=_workos_env(tmp_path, port),
        stdout=subprocess.PIPE,
        text=True,
    )
    assert process.stdout is not None
    assert "TEST DOUBLE" in process.stdout.readline()
    yield f"http://127.0.0.1:{port}/user_management"
    process.terminate()
    process.communicate(timeout=10)


def _authorize(workos: str, redirect: str, **asked: str) -> tuple[int, str, str]:
    return _ask(f"{workos}/authorize?{urllib.parse.urlencode({'redirect_uri': redirect, **asked})}")


@needs_ui_modules
def test_the_local_sign_in_sends_a_code_to_the_local_app_only(workos):
    status, location, _ = _authorize(workos, "https://example.com/callback", login_hint="anna@testwerk.example")
    assert (status, location) == (400, "")

    status, _, page = _authorize(workos, "http://localhost:3000/api/auth/callback")
    assert status == 200
    assert "Local sign-in" in page


@needs_ui_modules
def test_a_sign_in_code_works_once_and_only_with_its_verifier(workos):
    def code() -> str:
        challenge = base64.urlsafe_b64encode(hashlib.sha256(b"the verifier").digest()).decode().rstrip("=")
        _, location, _ = _authorize(
            workos,
            "http://localhost:3000/api/auth/callback",
            login_hint="anna@testwerk.example",
            code_challenge=challenge,
            state="kept",
        )
        returned = urllib.parse.parse_qs(urllib.parse.urlsplit(location).query)
        assert returned["state"] == ["kept"]
        return returned["code"][0]

    assert _ask(f"{workos}/authenticate", {"code": code(), "code_verifier": "another"})[0] == 400
    mine = {"code": code(), "code_verifier": "the verifier"}
    status, _, body = _ask(f"{workos}/authenticate", mine)
    assert status == 200
    assert json.loads(body)["user"]["email"] == "anna@testwerk.example"
    assert _ask(f"{workos}/authenticate", mine)[0] == 400


def test_a_running_process_restarts_when_its_code_or_settings_changed(tmp_path):
    script = f"""
      . "{STACK / "processes.sh"}"
      start sleeper / one sleep 60; first=$(cat "$RUN_DIR/sleeper.pid")
      start sleeper / one sleep 60; [ "$(cat "$RUN_DIR/sleeper.pid")" = "$first" ] && echo kept
      start sleeper / two sleep 60; [ "$(cat "$RUN_DIR/sleeper.pid")" != "$first" ] && echo restarted
      stop sleeper; running sleeper || echo stopped
    """
    (tmp_path / "run").mkdir()
    (tmp_path / "logs").mkdir()
    result = subprocess.run(
        ["bash", "-c", script],
        env={
            "PATH": os.environ["PATH"],
            "HOME": str(tmp_path),
            "LOCAL_STACK_DIR": str(tmp_path),
            "RUN_DIR": str(tmp_path / "run"),
            "LOG_DIR": str(tmp_path / "logs"),
        },
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    assert result.stdout.split() == ["kept", "restarted", "stopped"], result.stderr
