from __future__ import annotations

import datetime
import importlib.util
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEEK = "2026-W41"


@pytest.fixture(scope="module")
def mod():
    spec = importlib.util.spec_from_file_location("image_inputs", ROOT / "ci" / "image_inputs.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    sys.modules["image_inputs"] = module
    spec.loader.exec_module(module)
    return module


def test_copy_sources_reads_every_context_copy_and_skips_stage_copies(mod):
    dockerfile = """
FROM debian AS builder
# COPY commented/ ./out/
COPY pyproject.toml uv.lock ./
COPY --chown=app:app src/ ./src/
COPY --from=builder /app /app
ADD scripts/*.sh /usr/local/bin/
COPY apps/agent-host/entrypoint.py \\
     apps/agent-host/start_web.py ./deploy/
COPY ["configs/a.yml", "/etc/a.yml"]
copy lower/ ./lower/
"""
    assert mod.copy_sources(dockerfile) == [
        "pyproject.toml",
        "uv.lock",
        "src/",
        "scripts",
        "apps/agent-host/entrypoint.py",
        "apps/agent-host/start_web.py",
        "configs/a.yml",
        "lower/",
    ]


def test_the_backend_image_watches_what_its_dockerfile_copies(mod):
    backend = next(image for image in mod.IMAGES if image.name == "backend")
    inputs = mod.inputs(backend)

    assert "packages/ifc-spatial-py/src" in inputs
    assert {"apps/agent-host/Dockerfile", "apps/agent-host/src", "packages/agent/src", "uv.lock"} <= set(inputs)
    assert "tests" not in inputs and "docs" not in inputs


def test_a_test_or_a_readme_of_a_package_does_not_rebuild_the_backend_image(mod):
    backend = next(image for image in mod.IMAGES if image.name == "backend")
    listed = mod._git("ls-files", "--", *mod.inputs(backend)).splitlines()
    unused = [path for path in listed if "/tests/" in path or re.fullmatch(r"(packages|apps)/[^/]+/README\.md", path)]

    assert unused == [], "apps/agent-host/Dockerfile copies these: COPY the package's src/, not the package"


def test_every_image_names_only_inputs_this_commit_tracks(mod):
    assert set(mod.hashes("HEAD", week=WEEK)) == {image.name for image in mod.IMAGES}


def test_the_command_names_the_repository_an_image_is_pushed_to(mod, capsys):
    frontend = next(image for image in mod.IMAGES if image.name == "frontend")

    assert mod.main(["repository", "frontend"]) == 0
    assert capsys.readouterr().out == f"{frontend.repository}\n"


def test_the_code_runner_image_is_published_where_the_stack_pulls_it(mod):
    runner = next(image for image in mod.IMAGES if image.name == "code-runner")
    assert runner.repository == "code-runner"
    assert {"apps/code-runner/build", "apps/code-runner/src", "apps/code-runner/bin"} <= set(mod.inputs(runner))


def test_the_browser_renderer_image_is_published_where_the_stack_pulls_it(mod):
    renderer = next(image for image in mod.IMAGES if image.name == "browser-renderer")
    assert renderer.repository == "browser-renderer"
    assert {"apps/browser-renderer/src", "apps/browser-renderer/package.json"} <= set(mod.inputs(renderer))


def test_the_file_service_image_is_named_by_the_lockfile_the_sources_and_the_migrations(mod):
    files = next(image for image in mod.IMAGES if image.name == "files")
    assert files.repository == "files"
    assert set(mod.inputs(files)) == {
        "apps/files/.dockerignore",
        "apps/files/Dockerfile",
        "apps/files/Cargo.toml",
        "apps/files/Cargo.lock",
        "apps/files/rust-toolchain.toml",
        "apps/files/memory/Cargo.toml",
        "apps/files/memory/src",
        "apps/files/passages/Cargo.toml",
        "apps/files/passages/src",
        "apps/files/reader/Cargo.toml",
        "apps/files/reader/src",
        "apps/files/screening/Cargo.toml",
        "apps/files/screening/src",
        "apps/files/service/Cargo.toml",
        "apps/files/service/src",
        "apps/files/service/migrations",
        "apps/files/testing/Cargo.toml",
    }


def test_the_converter_image_is_named_by_the_brand_faces_it_installs(mod):
    converter = next(image for image in mod.IMAGES if image.name == "gotenberg")
    fonts = "packages/document-design/default/fonts"
    assert converter.repository == "gotenberg"
    assert set(mod.inputs(converter)) == {
        "deploy/gotenberg/Dockerfile",
        f"{fonts}/.dockerignore",
        *(
            f"{fonts}/{name}"
            for name in (
                "GeneralSans-Regular.ttf",
                "GeneralSans-Medium.ttf",
                "GeneralSans-Semibold.ttf",
                "GeneralSans-Italic.ttf",
                "SourceCodePro-Regular.ttf",
                "FFL.txt",
                "OFL.txt",
            )
        ),
    }


def test_a_copy_that_leaves_the_context_is_refused(mod):
    with pytest.raises(ValueError, match="leaves the build context"):
        mod._normalise("apps/workspace", "../../etc/passwd")


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@t", *args],
        cwd=repo,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def write(repo: Path, files: dict[str, str]) -> str:
    for name, text in files.items():
        path = repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "change")
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(mod, tmp_path, monkeypatch):
    git(tmp_path, "init", "-q", "-b", "develop")
    write(
        tmp_path,
        {
            "apps/agent-host/Dockerfile": "FROM debian\nCOPY src/ ./src/\nCOPY pyproject.toml ./\n",
            "src/app.py": "print(1)\n",
            "pyproject.toml": "[project]\n",
            "apps/workspace/deploy/Dockerfile": "FROM node\nCOPY . .\n",
            "apps/workspace/page.tsx": "export {}\n",
            "apps/website/Dockerfile": "FROM node\nCOPY . .\n",
            "apps/website/index.astro": "<p/>\n",
            "apps/cms/Dockerfile": "FROM node\nCOPY . .\n",
            "apps/cms/src/payload.config.ts": "export {}\n",
            "apps/code-runner/Dockerfile": "FROM node\nCOPY src ./src\n",
            "apps/code-runner/src/worker.js": "export {}\n",
            "apps/browser-renderer/Dockerfile": "FROM node\nCOPY src ./src\n",
            "apps/browser-renderer/src/server.mjs": "export {}\n",
            "apps/files/Dockerfile": "FROM rust\nCOPY service/src service/src\n",
            "apps/files/service/src/main.rs": "fn main() {}\n",
            "deploy/gotenberg/Dockerfile": "FROM gotenberg\nCOPY Face.ttf /usr/local/share/fonts/brand/\n",
            "packages/document-design/default/fonts/Face.ttf": "face\n",
            "docs/readme.md": "hi\n",
            "deploy/pulumi/Pulumi.prod.yaml": "config:\n  proj:baseDomain: live.example.org\n  proj:replicas: 2\n",
        },
    )
    monkeypatch.setattr(mod, "ROOT", tmp_path)
    return tmp_path


def test_only_an_input_change_renames_the_image(mod, repo):
    before = mod.hashes("HEAD", week=WEEK)
    write(repo, {"docs/readme.md": "changed\n"})
    assert mod.hashes("HEAD", week=WEEK) == before

    write(repo, {"src/app.py": "print(2)\n"})
    after = mod.hashes("HEAD", week=WEEK)
    assert after["backend"] != before["backend"]
    unchanged = ("frontend", "web", "cms", "code-runner", "browser-renderer", "files", "gotenberg")
    assert {k: after[k] for k in unchanged} == {k: before[k] for k in unchanged}


def test_the_website_is_built_for_the_domain_prod_serves(mod, repo):
    web = next(image for image in mod.IMAGES if image.name == "web")
    assert mod.build_args(web) == {"PUBLIC_SITE_URL": "https://live.example.org"}
    assert all(mod.build_args(image) == {} for image in mod.IMAGES if image.name != "web")

    before = mod.hashes("HEAD", week=WEEK)
    write(
        repo, {"deploy/pulumi/Pulumi.prod.yaml": "config:\n  proj:baseDomain: live.example.org\n  proj:replicas: 3\n"}
    )
    assert mod.hashes("HEAD", week=WEEK) == before, "another prod key does not rebuild the website"

    write(repo, {"deploy/pulumi/Pulumi.prod.yaml": "config:\n  proj:baseDomain: moved.example.org\n"})
    after = mod.hashes("HEAD", week=WEEK)
    assert after["web"] != before["web"], "the domain move rebuilds the website with its new address"
    assert {k: after[k] for k in ("frontend", "backend")} == {k: before[k] for k in ("frontend", "backend")}


def test_a_new_week_renames_every_image_so_base_images_are_refreshed(mod, repo):
    this_week, next_week = mod.hashes("HEAD", week=WEEK), mod.hashes("HEAD", week="2026-W42")

    assert all(this_week[name] != next_week[name] for name in this_week)
    assert mod.iso_week(__import__("datetime").date(2026, 10, 9)) == WEEK


def test_a_copied_path_the_commit_does_not_track_fails_loudly(mod, repo):
    write(repo, {"apps/agent-host/Dockerfile": "FROM debian\nCOPY generated/ ./generated/\n"})

    with pytest.raises(ValueError, match="does not track"):
        mod.hashes("HEAD", week=WEEK)


def test_a_pull_request_builds_the_images_it_changes(mod, repo):
    base = git(repo, "rev-parse", "HEAD")
    git(repo, "checkout", "-q", "-b", "feature")
    write(repo, {"apps/workspace/page.tsx": "export const x = 1\n"})
    git(repo, "checkout", "-q", "develop")
    moved = write(repo, {"src/app.py": "print(3)\n"})
    git(repo, "checkout", "-q", "feature")

    build, images = mod.plan_pull_request(moved, week=WEEK)

    assert [entry["name"] for entry in build] == ["frontend"]
    assert [entry["name"] for entry in images] == [
        "backend",
        "frontend",
        "web",
        "cms",
        "code-runner",
        "browser-renderer",
        "files",
        "gotenberg",
    ]
    assert build[0]["repository"] == "grid-oib-frontend" and build[0]["context"] == "apps/workspace"
    assert next(entry for entry in images if entry["name"] == "cms")["repository"] == "cms"
    assert next(entry for entry in images if entry["name"] == "code-runner")["repository"] == "code-runner"
    assert mod.plan_pull_request(base, week=WEEK)[0] == build


def test_a_release_note_renames_the_app_and_website_images_on_push_only(mod, repo):
    write(repo, {"releasenotes/notes/a.yaml": "features:\n  - one\n", "scripts/release_notes/cli.py": "pass\n"})
    base = git(repo, "rev-parse", "HEAD")
    pushed = mod.hashes("HEAD", week=WEEK)
    git(repo, "checkout", "-q", "-b", "note")
    write(repo, {"releasenotes/notes/b.yaml": "fixes:\n  - two\n"})

    after = mod.hashes("HEAD", week=WEEK)
    assert [name for name in after if after[name] != pushed[name]] == ["frontend", "web"]
    assert mod.plan_pull_request(base, week=WEEK)[0] == [], "a note alone builds no image on a pull request"

    write(repo, {"scripts/release_notes/cli.py": "print()\n"})
    assert [entry["name"] for entry in mod.plan_pull_request(base, week=WEEK)[0]] == ["frontend", "web"]


def test_a_pull_request_that_moves_an_image_builds_it(mod, repo):
    git(repo, "mv", "apps/website", "site-before-the-move")
    git(repo, "commit", "-q", "-m", "the old layout")
    base = git(repo, "rev-parse", "HEAD")
    git(repo, "checkout", "-q", "-b", "move")
    git(repo, "mv", "site-before-the-move", "apps/website")
    git(repo, "commit", "-q", "-m", "the move")

    build, _ = mod.plan_pull_request(base, week=WEEK)

    assert [entry["name"] for entry in build] == ["web"]


@pytest.mark.parametrize(
    ("answers", "expected"),
    [
        (
            {
                "backend": True,
                "frontend": True,
                "web": True,
                "cms": True,
                "code-runner": True,
                "browser-renderer": True,
                "files": True,
                "gotenberg": True,
            },
            [],
        ),
        (
            {
                "backend": True,
                "frontend": False,
                "web": True,
                "cms": True,
                "code-runner": True,
                "browser-renderer": True,
                "files": True,
                "gotenberg": True,
            },
            ["frontend"],
        ),
        (
            {
                "backend": None,
                "frontend": True,
                "web": True,
                "cms": True,
                "code-runner": True,
                "browser-renderer": True,
                "files": True,
                "gotenberg": True,
            },
            ["backend"],
        ),
        (
            {
                "backend": True,
                "frontend": True,
                "web": True,
                "cms": False,
                "code-runner": True,
                "browser-renderer": True,
                "files": True,
                "gotenberg": True,
            },
            ["cms"],
        ),
        (
            {
                "backend": True,
                "frontend": True,
                "web": True,
                "cms": True,
                "code-runner": None,
                "browser-renderer": True,
                "files": True,
                "gotenberg": True,
            },
            ["code-runner"],
        ),
        (
            {
                "backend": True,
                "frontend": True,
                "web": True,
                "cms": True,
                "code-runner": True,
                "browser-renderer": True,
                "files": True,
                "gotenberg": False,
            },
            ["gotenberg"],
        ),
    ],
)
def test_a_push_builds_what_the_registry_does_not_have(mod, repo, answers, expected):
    asked: list[tuple[str, str]] = []

    def published(name: str, tag: str):
        asked.append((name, tag))
        return answers[name]

    build, _ = mod.plan_push(published, week=WEEK)

    assert [entry["name"] for entry in build] == expected
    hashes = mod.hashes("HEAD", week=WEEK)
    assert asked == [
        (name, f"inputs-{hashes[name]}")
        for name in ("backend", "frontend", "web", "cms", "code-runner", "browser-renderer", "files", "gotenberg")
    ]


def lookup(mod, tmp_path, monkeypatch, *, key: bool, verifies: bool = True, found: int = 0):
    calls = tmp_path / "calls"
    find = tmp_path / "find.sh"
    find.write_text(f'echo "$3${{WITH_DIGEST:+ sha256:d1}}"\nexit {found}\n')
    signature = tmp_path / "signature.sh"
    signature.write_text(f'echo "$*" >> {calls}\nexit {0 if verifies else 1}\n')
    public_key = tmp_path / "cosign.pub"
    if key:
        public_key.write_text("key")
    monkeypatch.setattr(mod, "FIND_PUBLISHED_TAG", find)
    monkeypatch.setattr(mod, "IMAGE_SIGNATURE", signature)
    monkeypatch.setattr(mod, "PUBLIC_KEY", public_key)
    answer = mod.registry_lookup("Acme")("backend", "inputs-abc")
    return answer, calls.read_text().splitlines() if calls.exists() else []


def test_without_a_public_key_a_published_tag_is_enough(mod, tmp_path, monkeypatch):
    assert lookup(mod, tmp_path, monkeypatch, key=False) == (True, [])


def test_with_a_public_key_an_image_counts_only_by_its_build_signature(mod, tmp_path, monkeypatch):
    answer, calls = lookup(mod, tmp_path, monkeypatch, key=True)

    assert answer is True
    assert len(calls) == 1 and calls[0].startswith("verify ghcr.io/acme/")
    assert calls[0].endswith("@sha256:d1 backend inputs:abc")


def test_a_planted_inputs_tag_is_built_again(mod, tmp_path, monkeypatch):
    assert lookup(mod, tmp_path, monkeypatch, key=True, verifies=False)[0] is False


@pytest.mark.parametrize(("found", "answer"), [(1, False), (2, None)])
def test_nothing_is_verified_that_the_registry_did_not_name(mod, tmp_path, monkeypatch, found, answer):
    assert lookup(mod, tmp_path, monkeypatch, key=True, found=found) == (answer, [])


def test_only_a_hash_this_commit_gives_passes_the_check(mod, repo):
    today = datetime.date(2026, 10, 7)
    own = mod.hashes("HEAD", week=mod.iso_week(today))
    earlier = mod.hashes("HEAD", week=mod.iso_week(today - datetime.timedelta(days=7)))
    claims = [f"backend={own['backend']}", f"web={earlier['web']}"]
    assert mod.not_this_commits(claims, today=today) == []

    write(repo, {"src/app.py": "print(2)\n"})

    wrong = [f"backend={own['backend']}", f"web={own['backend']}", "unknown=abc"]
    assert mod.not_this_commits(wrong, today=today) == wrong
