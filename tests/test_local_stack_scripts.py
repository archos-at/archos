from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import httpx
import jwt
import pytest

from agent.common.decisions import Decision
from agent.common.decisions import box
from agent.common.decisions import choice
from agent.common.decisions import noul
from agent.common.decisions import score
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


@needs_node
@pytest.mark.parametrize(
    ("asked", "reached"),
    [
        ("https://api.workos.com/users", "http://127.0.0.1:4010/users"),
        ("https://authkit.example/oauth2/jwks", "http://127.0.0.1:4010/oauth2/jwks"),
        ("https://authkit.example.org/oauth2/jwks", "https://authkit.example.org/oauth2/jwks"),
    ],
)
def test_the_workos_redirect_sends_both_sign_in_hosts_and_no_other_to_the_stack(asked, reached):
    program = (
        "globalThis.fetch = async (url) => console.log(url);"
        f"require({json.dumps(str(STACK / 'workos-redirect.cjs'))}); fetch({json.dumps(asked)})"
    )
    result = subprocess.run(
        ["node", "-e", program],
        env={
            "PATH": os.environ["PATH"],
            "LOCAL_STACK_WORKOS_ORIGIN": "http://127.0.0.1:4010",
            "LOCAL_STACK_AUTHKIT_DOMAIN": "authkit.example",
        },
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout.strip() == reached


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


def test_a_check_of_flags_that_do_not_exist_is_refused_before_it_looks_at_the_stack(tmp_path):
    result = subprocess.run(
        ["bash", str(STACK / "local-stack.sh"), "check", "every"],
        env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "LOCAL_STACK_DIR": str(tmp_path)},
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode != 0
    assert "check takes usual or all, not 'every'" in result.stderr


def test_a_checkout_takes_a_place_of_its_own(tmp_path):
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


def test_the_place_of_a_checkout_that_is_gone_comes_last_and_never_while_it_runs(tmp_path):
    places = tmp_path / "local-stack"
    env = {"LOCAL_STACK_PLACES": str(places)}
    alive = tmp_path / "alive"
    alive.mkdir()
    for number in range(9):
        place = tmp_path / (f"local-stack-{number}" if number else "local-stack")
        (place / "run").mkdir(parents=True)
        (place / "checkout").write_text(f"{alive if number > 1 else tmp_path / 'gone'}\n")
    (places / "run" / "api.pid").write_text(f"{os.getpid()}\n")
    assert _defaults('echo "$LOCAL_STACK_PLACE"', **env) == "9"

    (tmp_path / "local-stack-9").mkdir()
    (tmp_path / "local-stack-9" / "checkout").write_text(f"{alive}\n")
    assert _defaults('echo "$LOCAL_STACK_PLACE"', **env) == "1"


@pytest.mark.parametrize("before", ["", "/a/checkout/that/is/gone"])
def test_two_checkouts_that_start_at_once_do_not_share_a_place(tmp_path, before):
    place = tmp_path / "local-stack"
    place.mkdir()
    if before:
        (place / "checkout").write_text(f"{before}\n")
    claims = []
    for number in range(8):
        scripts = tmp_path / f"checkout-{number}" / "scripts" / "local-stack"
        scripts.mkdir(parents=True)
        for name in ("defaults.sh", "places.sh"):
            shutil.copy(STACK / name, scripts / name)
        script = f'. "{scripts / "defaults.sh"}"; claim_place "{place}" && echo "$REPO_ROOT"'
        env = {"PATH": os.environ["PATH"], "LOCAL_STACK_DIR": str(place)}
        claims.append(subprocess.Popen(["bash", "-c", script], env=env, stdout=subprocess.PIPE, text=True))
    winners = [claim.communicate()[0].strip() for claim in claims]
    assert [winner for winner in winners if winner] == [(place / "checkout").read_text().strip()]


def test_a_checkout_without_a_stack_leaves_the_one_it_was_offered_alone(tmp_path):
    alive = tmp_path / "alive"
    alive.mkdir()
    for number in range(10):
        place = tmp_path / (f"local-stack-{number}" if number else "local-stack")
        (place / "postgres").mkdir(parents=True)
        (place / "checkout").write_text(f"{alive if number else tmp_path / 'gone'}\n")
    result = subprocess.run(
        ["bash", str(STACK / "local-stack.sh"), "reset"],
        env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "LOCAL_STACK_PLACES": str(tmp_path / "local-stack")},
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 1
    assert "this checkout has no stack" in result.stderr
    assert (tmp_path / "local-stack" / "postgres").is_dir()


def test_reset_drops_nothing_of_a_checkout_that_took_the_place_meanwhile(tmp_path):
    place = tmp_path / "local-stack"
    alive = tmp_path / "alive"
    alive.mkdir()
    script = f"""
      set -- status; . "{STACK / "local-stack.sh"}" >/dev/null
      mkdir -p "{place}/postgres"; echo "{alive}" >"{place}/checkout"
      cmd_reset
    """
    result = subprocess.run(
        ["bash", "-c", script],
        env={"PATH": os.environ["PATH"], "HOME": str(tmp_path), "LOCAL_STACK_PLACES": str(place)},
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 1
    assert "nothing dropped" in result.stderr
    assert (place / "postgres").is_dir()


def _files_kind(stack: Path, built: Path, **env: str) -> str:
    settings = {"UI_URL": "", "WORKOS_URL": "", "LOCAL_STACK_DIR": str(stack), **env}
    return _defaults(f'. "{STACK / "services.sh"}"; REPO_ROOT=/nowhere; files_kind "{built}"', **settings)


def test_a_stack_keeps_the_file_service_that_has_its_documents(tmp_path):
    built = tmp_path / "files"
    assert _files_kind(tmp_path, built) == "fake"
    (tmp_path / "files-kind").write_text("real\n")
    assert _files_kind(tmp_path, built) == "real"

    built.touch(mode=0o755)
    (tmp_path / "files-kind").write_text("fake\n")
    assert _files_kind(tmp_path, built) == "fake"
    assert _files_kind(tmp_path, built, LOCAL_STACK_FILES="real") == "real"
    (tmp_path / "files-kind").unlink()
    assert _files_kind(tmp_path, built) == "real"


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


def test_the_ui_asks_the_stand_in_for_models_unless_the_provider_is_chosen():
    sources = " ".join(f'. "{STACK / name}";' for name in ("services.sh", "ui.sh"))
    show = f"{sources} ui_env; printf '%s\\n' \"${{UI_ENV[@]}}\""
    shell = {
        "UI_URL": "",
        "WORKOS_URL": "",
        "DB_URL_RUNTIME": "",
        "REDIS_URL_LOCAL": "",
        "OPENROUTER_API_KEY": "sk-real",
    }
    stand_in = _defaults(show, **shell)
    assert "OPENROUTER_BASE_URL=http://127.0.0.1:" in stand_in
    assert "sk-real" not in stand_in
    provider = _defaults(show, **shell, LOCAL_STACK_LLM="provider")
    assert "OPENROUTER_API_KEY=sk-real" in provider
    assert "OPENROUTER_BASE_URL" not in provider


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


@pytest.fixture
def stand_in_model():
    port = _free_port()
    env = {"PATH": os.environ["PATH"], "LOCAL_STACK_LLM_PORT": str(port)}
    process = subprocess.Popen(["node", str(STACK / "fake-llm.mjs")], env=env, stdout=subprocess.PIPE, text=True)
    assert process.stdout is not None
    assert "listening" in process.stdout.readline()
    yield f"http://127.0.0.1:{port}/api/v1"
    process.terminate()
    process.communicate(timeout=10)


@needs_node
def test_the_stand_in_model_answers_every_kind_of_question_and_survives_a_bad_one(stand_in_model):
    questions = {
        "one": choice("Which?", {"a": "first", "b": "second"}),
        "rank": score("How good?", ["bad", "good"]),
        "where": box("Where?"),
        "is": noul("Is it?", true="yes", false="no"),
    }
    assert _ask(f"{stand_in_model}/decisions", {"questions": {"broken": {"type": "choice"}}})[0] == 500
    status, _, body = _ask(f"{stand_in_model}/decisions", {"questions": questions})
    assert status == 200
    decided = Decision(answers=json.loads(body)["answers"])
    assert (decided.choice("one")[0], decided.score("rank"), decided.noul("is")) == ("a", 0.0, 0.0)
    assert decided.box("where") == ((0.0, 0.0, 1.0, 1.0), 0.0)


@needs_node
def test_the_stand_in_model_lists_the_default_model_as_the_app_reads_it(stand_in_model):
    default = re.search(r"DEFAULT_MODEL:-([^}]+)", (STACK.parents[1] / "configs/config_oib_openrouter.yml").read_text())
    assert default is not None
    models = {model["id"] for model in json.loads(_ask(f"{stand_in_model}/models")[2])["data"]}
    retained = {model["model_id"] for model in json.loads(_ask(f"{stand_in_model}/endpoints/zdr")[2])["data"]}
    assert default[1] in models == retained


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
                "LOCAL_STACK_PREVIEW_PORT": str(_free_port()),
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
        "LOCAL_STACK_AUTHKIT_DOMAIN": "authkit.example",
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


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class _StayHere(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args):
        return None


def _ask(url: str, body: dict[str, Any] | None = None) -> tuple[int, str, str]:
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
    port = _free_port()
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


@needs_ui_modules
def test_a_client_token_is_signed_with_the_served_key_for_this_stacks_door(workos, tmp_path):
    token = subprocess.run(
        ["node", str(STACK / "fake-workos.mjs"), "token", "clara"],
        env=_workos_env(tmp_path),
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    _, _, keys = _ask(f"{workos.removesuffix('/user_management')}/oauth2/jwks")
    [key] = jwt.PyJWKSet.from_json(keys).keys
    claims = jwt.decode(
        token,
        key,
        algorithms=["RS256"],
        issuer="https://authkit.example",
        audience="http://localhost:3000/api/mcp",
    )
    assert claims["sub"].startswith("user_01LOCALCLARA")
    assert claims["org_id"]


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


@needs_ui_modules
def test_the_sign_in_page_changes_only_the_flags_a_person_moved_on_it(workos, tmp_path):
    def sign_in(shown: str, *picked: str) -> int:
        asked = [("redirect_uri", "http://localhost:3000/api/auth/callback"), ("login_hint", "anna@testwerk.example")]
        asked += [("flags_shown", shown), *(("flag", slug) for slug in picked)]
        return _ask(f"{workos}/authorize?{urllib.parse.urlencode(asked)}")[0]

    assert sign_in("skills", "skills") == 302
    assert not (tmp_path / "flags.json").exists()

    _flags(tmp_path, "none,+web-search")
    assert sign_in("skills", "skills", "collaboration") == 302
    assert _on(_flags(tmp_path)) == {"web-search", "collaboration"}

    assert sign_in("", "no-such-flag") == 400
    assert _on(_flags(tmp_path)) == {"web-search", "collaboration"}


def _processes(tmp_path: Path, script: str) -> subprocess.CompletedProcess[str]:
    (tmp_path / "run").mkdir()
    (tmp_path / "logs").mkdir()
    return subprocess.run(
        ["bash", "-euo", "pipefail", "-c", f'. "{STACK / "processes.sh"}"; {script}'],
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


@pytest.mark.parametrize("started", [" 1", ""])
def test_a_process_number_that_may_be_another_programs_by_now_is_left_alone(tmp_path, started):
    with subprocess.Popen(["sleep", "60"], start_new_session=True) as other:
        script = f"""
          echo "{other.pid}{started}" >"$RUN_DIR/api.pid"
          running api || echo "not ours"
          stop api; [ -f "$RUN_DIR/api.pid" ] || echo forgotten
        """
        result = _processes(tmp_path, script)
        alive = other.poll() is None
        other.kill()
    assert result.stdout.splitlines() == ["not ours", "forgotten"], result.stderr
    assert alive


def test_a_running_process_restarts_when_its_code_or_settings_changed(tmp_path):
    script = """
      start sleeper / one sleep 60; first=$(cat "$RUN_DIR/sleeper.pid")
      start sleeper / one sleep 60; [ "$(cat "$RUN_DIR/sleeper.pid")" = "$first" ] && echo kept
      start sleeper / two sleep 60; [ "$(cat "$RUN_DIR/sleeper.pid")" != "$first" ] && echo restarted
      stop sleeper; running sleeper || echo stopped
    """
    result = _processes(tmp_path, script)
    assert result.stdout.split() == ["kept", "restarted", "stopped"], result.stderr


@pytest.mark.parametrize("serves_grpc", [True, False])
def test_the_file_service_is_not_started_on_a_qdrant_that_serves_no_grpc(tmp_path, serves_grpc):
    with socket.socket() as grpc:
        grpc.bind(("127.0.0.1", 0))
        if serves_grpc:
            grpc.listen()
        script = f"""
          . "{STACK / "stores.sh"}"
          wait_http() {{ :; }}; stop() {{ echo "stopped $1"; }}
          LOCAL_STACK_QDRANT_PORT=1 LOCAL_STACK_QDRANT_GRPC_PORT={grpc.getsockname()[1]}
          vector_store_answers; echo answers
        """
        result = _processes(tmp_path, script)
    assert result.stdout.splitlines() == (["answers"] if serves_grpc else ["stopped qdrant"]), result.stderr
    assert (result.returncode == 0) == serves_grpc


def test_no_outgoing_connection_gets_the_grpc_port_of_qdrant(tmp_path):
    port = int(_defaults('echo "$LOCAL_STACK_QDRANT_GRPC_PORT"', LOCAL_STACK_DIR=str(tmp_path)))
    assert port < 32768, "Linux gives outgoing connections 32768 to 60999, and Qdrant only logs that it lost the port"


@needs_node
def test_the_stand_in_file_service_links_to_a_file_it_keeps(tmp_path):
    keys = _defaults(
        'printf "%s\n" "$FILES_SIGNING_KEY" "$FILES_CALLER_KEY" "$FILES_GRANT_TOKEN"',
        FILES_SIGNING_KEY="",
        FILES_CALLER_KEY="",
        FILES_GRANT_TOKEN="",
    )
    signing, caller, grant = keys.split()
    port = _free_port()
    service = f"http://127.0.0.1:{port}"
    process = subprocess.Popen(
        ["node", str(STACK / "fake-files.mjs")],
        env={
            "PATH": os.environ["PATH"],
            "LOCAL_STACK_DIR": str(tmp_path),
            "LOCAL_STACK_FILES_PORT": str(port),
            "FILES_CALLER_KEY": caller,
            "FILES_GRANT_TOKEN": grant,
        },
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        assert process.stdout is not None
        assert "TEST DOUBLE" in process.stdout.readline()
        pem = f"-----BEGIN PRIVATE KEY-----\n{signing}\n-----END PRIVATE KEY-----\n"
        now = int(time.time())
        bearer = jwt.encode({"aud": "files", "org": "org_1", "exp": now + 60}, pem, algorithm="EdDSA")
        headers = {"authorization": f"Bearer {bearer}", "content-type": "text/plain"}
        file = f"{service}/v1/files/6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"
        with httpx.Client(trust_env=False, headers=headers) as client:
            kept = client.put(file, params={"home": "upload.user_1"}, content=b"Tuer T04")
            assert kept.status_code == 201, kept.text
            made = client.post(f"{file}/link", json={"name": "notes.txt", "seconds": 60})
            assert made.status_code == 200, made.text
            link = made.json()["url"].replace("localhost", "127.0.0.1")
        assert httpx.get(link, trust_env=False).content == b"Tuer T04"
        assert httpx.get(f"{link}x", trust_env=False).status_code == 403
    finally:
        process.terminate()
        process.communicate(timeout=10)


def _can_box() -> bool:
    if shutil.which("pasta") is None or shutil.which("bwrap") is None:
        return False
    tried = subprocess.run(
        ["pasta", "--splice-only", "-f", "--", "bwrap", "--unshare-user", "--ro-bind", "/", "/", "true"],
        capture_output=True,
        check=False,
    )
    return tried.returncode == 0


@needs_node
@pytest.mark.skipif(not _can_box(), reason="no pasta or bwrap that may run here")
def test_the_box_of_the_code_runner_reaches_no_port_file_or_setting_of_this_machine(tmp_path):
    runner = tmp_path / "runner"
    (runner / "bin").mkdir(parents=True)
    (tmp_path / "secret").write_text("not for a script")
    (runner / "bin" / "server.mjs").write_text("""
import fs from 'node:fs'
import http from 'node:http'
const reaches = (address) => fetch(address).then(() => true, () => false)
const works = (act) => { try { act(); return true } catch { return false } }
http.createServer(async (request, response) => {
  const asked = new URL(request.url, 'http://box').searchParams
  response.end(JSON.stringify({
    port: await reaches(asked.get('port')),
    file: works(() => fs.readFileSync(asked.get('file'))),
    ownCode: works(() => fs.writeFileSync('bin/server.mjs', '')),
    storage: works(() => fs.writeFileSync(`${process.env.CODE_RUNNER_STORAGE_DIR}/a`, '')),
    setting: 'OPENROUTER_API_KEY' in process.env,
  }))
}).listen(Number(process.env.PORT), process.env.HOST)
""")
    port, other = _free_port(), socket.create_server(("127.0.0.1", 0))
    box = subprocess.Popen(
        ["bash", str(STACK / "runner-box.sh"), str(runner), str(port), str(tmp_path / "storage")],
        env={"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "OPENROUTER_API_KEY": "sk-real"},
        start_new_session=True,
    )
    try:
        asked = {"port": f"http://127.0.0.1:{other.getsockname()[1]}", "file": str(tmp_path / "secret")}
        transport = httpx.HTTPTransport(retries=0)
        with httpx.Client(transport=transport, timeout=10) as client:
            for _ in range(100):
                try:
                    found = client.get(f"http://127.0.0.1:{port}", params=asked).json()
                    break
                except httpx.TransportError:
                    time.sleep(0.1)
            else:
                pytest.fail("the box never answered")
        assert found == {"port": False, "file": False, "ownCode": False, "storage": True, "setting": False}
    finally:
        os.killpg(box.pid, signal.SIGTERM)
        box.wait(timeout=10)
        other.close()
