from __future__ import annotations

import json
import os
import re
import subprocess
import tarfile
from collections.abc import Iterator
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
DOCKERFILE = "deploy/ci-runner/Dockerfile"


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def one(pattern: str, relative: str) -> str:
    found = re.findall(pattern, read(relative), flags=re.MULTILINE)
    assert len(found) == 1, f"expected one match for {pattern!r} in {relative}, found {found}"
    return found[0]


def runner_arg(name: str) -> str:
    return one(rf"^ARG {name}=(\S+)$", DOCKERFILE)


def action_default(action: str) -> str:
    return one(r'^\s+default: "([0-9.]+)"$', f".github/actions/{action}/action.yml")


def test_ci_tests_against_productions_qdrant():
    production = one(r'"qdrantImage"\) \?\? "qdrant/qdrant:v([0-9.]+)"', "deploy/pulumi/src/config/qdrant.ts")

    assert one(r'^QDRANT_VERSION="([0-9.]+)"$', "scripts/qdrant-test-server.sh") == production
    assert runner_arg("QDRANT_VERSION") == production
    assert one(r"QDRANT_IMAGE:-qdrant/qdrant:v([0-9.]+)\}", "deploy/compose/docker-compose.yaml") == production
    assert set(re.findall(r"qdrant/qdrant:v([0-9.]+)", read(".github/workflows/ci.yml"))) == {production}


def test_the_runner_image_carries_the_binary_the_script_would_download():
    linux = one(r'Linux-x86_64\) echo "x86_64-unknown-linux-gnu ([a-f0-9]{64})"', "scripts/qdrant-test-server.sh")

    assert runner_arg("QDRANT_SHA256") == linux


def test_the_release_runners_job_guard_was_proven_on_the_runner_the_image_carries():
    proof = "deploy/pulumi/scripts/prove_release_job_guard.py"
    carried = one(r"^FROM ghcr\.io/actions/actions-runner:([0-9.]+)@", DOCKERFILE)
    proven = one(r'^PROVEN_ON = "([0-9.]+)"$', proof)

    assert carried == proven, f"run {proof} on the new runner, then move PROVEN_ON"


def test_the_runner_image_runs_productions_postgres_major():
    production = one(r'imageName: "ghcr\.io/cloudnative-pg/postgresql:(\d+)"', "deploy/pulumi/src/data/cnpg.ts")

    assert runner_arg("POSTGRES_MAJOR") == production


def test_the_runner_image_scanners_are_the_versions_ci_runs():
    trivy = one(r'^\s+TRIVY_VERSION: "([0-9.]+)"$', ".github/workflows/ci.yml")
    workflows = ("ci.yml", "security.yml", "ci-buildkit-image.yml")
    scanning = "".join(read(f".github/workflows/{name}") for name in workflows)
    gitleaks = set(re.findall(r"zricethezav/gitleaks:v([0-9.]+)", scanning))
    semgrep = set(re.findall(r"semgrep/semgrep:([0-9.]+)", scanning))
    assert set(re.findall(r'TRIVY_VERSION: "([0-9.]+)"', scanning)) == {trivy}

    assert one(r"^FROM aquasec/trivy:([0-9.]+)@sha256:[a-f0-9]{64} AS trivy$", DOCKERFILE) == trivy
    assert {one(r"^FROM zricethezav/gitleaks:v([0-9.]+)@sha256:[a-f0-9]{64} AS gitleaks$", DOCKERFILE)} == gitleaks
    assert {runner_arg("SEMGREP_VERSION")} == semgrep


def test_the_runner_image_toolchains_are_the_ones_the_setup_steps_pin():
    assert runner_arg("NODE_VERSION") == read(".node-version").strip()
    assert runner_arg("TASK_VERSION") == action_default("setup-task")
    python = one(r'^\s+default: "(3\.\d+)"$', ".github/actions/setup-python-env/action.yml")
    assert runner_arg("PYTHON_VERSION").startswith(f"{python}.")
    playwright = json.loads(read("apps/website/package.json"))["devDependencies"]["playwright"]
    assert runner_arg("PLAYWRIGHT_VERSION") == playwright


def test_every_base_image_in_the_runner_image_is_pinned_by_digest():
    stages = {"scratch"}
    for line in read(DOCKERFILE).splitlines():
        if line.startswith("FROM "):
            image, _, stage = line.removeprefix("FROM ").partition(" AS ")
            assert image in stages or re.search(r"@sha256:[a-f0-9]{64}$", image), f"unpinned base image: {line}"
            stages.add(stage)


def workflow_env(name: str) -> str:
    return one(rf'^\s+{name}: "([^"]+)"$', ".github/workflows/ci.yml")


def test_the_runner_image_carries_the_binaries_ci_otherwise_downloads():
    for name in ("OTELCOL_VERSION", "OTELCOL_SHA256", "CARGO_DENY_VERSION", "CARGO_DENY_SHA256"):
        assert runner_arg(name) == workflow_env(name), f"move {name} in ci.yml and {DOCKERFILE} together"


def test_the_setup_actions_ask_for_the_uv_the_runner_image_carries():
    for action in ("setup-python-env", "setup-workspace"):
        asked = one(r'^\s+version: "([0-9.]+)"$', f".github/actions/{action}/action.yml")
        assert asked == runner_arg("UV_VERSION"), f"{action} would download uv on every job"


def test_the_dependency_scan_is_one_version_on_either_runner():
    workflow = ".github/workflows/security.yml"
    action = one(r"osv-scanner-action/osv-scanner-action@[a-f0-9]{40} # v([0-9.]+)$", workflow)

    assert one(r'^\s+OSV_SCANNER_VERSION: "([0-9.]+)"$', workflow) == action, (
        "move OSV_SCANNER_VERSION and OSV_SCANNER_SHA256 with the action, for runners with no container runtime"
    )


def test_the_runner_image_carries_the_object_store_the_local_stack_runs():
    stores = "scripts/local-stack/stores.sh"

    assert runner_arg("SEAWEED_VERSION") == one(r'^SEAWEED_VERSION="([0-9.]+)"$', stores)
    assert runner_arg("SEAWEED_SHA256") == one(r'^\s+Linux-x86_64\) echo "linux_amd64 ([a-f0-9]+)" ;;$', stores)
    dragonfly = one(r'^const DRAGONFLY_IMAGE = "(\S+)";$', "deploy/pulumi/src/data/dragonfly.ts")
    assert one(r"^FROM (\S+dragonfly\S+?)@sha256:[a-f0-9]{64} AS dragonfly$", DOCKERFILE) == dragonfly


def test_the_test_stores_started_from_binaries_are_the_ones_the_compose_file_names():
    script = "scripts/local-stack/files-test-stores.sh"
    stores = "apps/files/test-stores.yaml"

    assert one(r'^DRAGONFLY_VERSION="([0-9.]+)"$', "scripts/local-stack/stores.sh") == one(
        r"dragonfly:v([0-9.]+)$", stores
    )
    assert one(r'^SEAWEED_VERSION="([0-9.]+)"$', "scripts/local-stack/stores.sh") == one(
        r"seaweedfs:([0-9.]+)$", stores
    )
    assert one(r"^POSTGRES_MAJOR=(\d+)$", script) == one(r"postgres:(\d+)", stores)


def test_a_change_to_what_the_runner_image_bakes_rebuilds_it():
    let_in = {
        line.removeprefix("!") for line in read(f"{DOCKERFILE}.dockerignore").splitlines() if line.startswith("!")
    }
    workflow = yaml.safe_load(read(".github/workflows/ci-runner-image.yml"))
    paths = set(workflow[True]["push"]["paths"])

    # Not .github: see the head of Dockerfile.dockerignore.
    missed = {path for path in let_in - paths if not path.startswith(("deploy/ci-runner/", ".github/"))}
    assert not missed, "add these to the push paths of .github/workflows/ci-runner-image.yml"


ARCHIVES_SCRIPT = ROOT / "deploy/ci-runner/action-archives.sh"


def uses_values(node: object) -> Iterator[str]:
    if isinstance(node, dict):
        for key, value in node.items():
            yield from [value] if key == "uses" and isinstance(value, str) else uses_values(value)
    elif isinstance(node, list):
        for value in node:
            yield from uses_values(value)


def test_the_runner_image_collects_every_action_ci_uses():
    folders = re.findall(r"^COPY (\.github/\S+) /", read(DOCKERFILE), flags=re.MULTILINE)
    listed = subprocess.run(
        ["bash", ARCHIVES_SCRIPT, "pins", *folders], cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout.splitlines()
    files = [path for path in (ROOT / ".github").rglob("*") if path.suffix in {".yml", ".yaml"}]
    used = {value for path in files for value in uses_values(yaml.safe_load(path.read_text(encoding="utf-8")))}
    assert any(value.startswith("actions/checkout@") for value in used)

    missed = set()
    for value in used:
        if value.startswith(("./.github/", "docker://")):
            continue
        pinned = re.fullmatch(r"([^/@]+/[^/@]+)(?:/[^@]+)?@([0-9a-f]{40})", value)
        if not pinned or f"{pinned[1]} {pinned[2]}" not in listed:
            missed.add(value)

    assert not missed, (
        f"write each as `uses: owner/repo@<full commit id>` on a line of its own, in {' or '.join(folders)}: "
        "deploy/ci-runner/action-archives.sh collects nothing else, and the runners would download it on every job"
    )


def test_an_action_archive_is_laid_out_where_the_runner_looks(tmp_path: Path):
    def git(*args: str) -> str:
        identity = ["-c", "user.name=ci", "-c", "user.email=ci@example.com"]
        return subprocess.run(
            ["git", "-C", tmp_path / "owner/name", *identity, *args], check=True, capture_output=True, text=True
        ).stdout.strip()

    (tmp_path / "owner/name").mkdir(parents=True)
    git("init", "-q")
    (tmp_path / "owner/name/action.yml").write_text("name: pinned\n", encoding="utf-8")
    git("add", "-A")
    git("commit", "-qm", "pinned")
    pinned = git("rev-parse", "HEAD")
    (tmp_path / "owner/name/action.yml").write_text("name: moved on\n", encoding="utf-8")
    git("commit", "-qam", "moved on")
    (tmp_path / "pins").write_text(f"owner/name {pinned}\n", encoding="utf-8")
    # GitHub's feed, spelling the owner as the pin does not: the runner looks up GitHub's spelling.
    feed = tmp_path / "bin/curl"
    feed.parent.mkdir()
    feed.write_text(f"#!/bin/sh\necho '<id>tag:github.com,2008:/Owner/name/commits/{pinned}</id>'\n", encoding="utf-8")
    feed.chmod(0o755)
    from_disk = {
        "PATH": f"{feed.parent}{os.pathsep}{os.environ['PATH']}",
        "GIT_CONFIG_COUNT": "1",
        "GIT_CONFIG_KEY_0": f"url.{tmp_path.as_uri()}/.insteadOf",
        "GIT_CONFIG_VALUE_0": "https://github.com/",
    }

    subprocess.run(
        ["bash", ARCHIVES_SCRIPT, "fetch", tmp_path / "pins", tmp_path / "out"],
        env=os.environ | from_disk,
        check=True,
    )

    with tarfile.open(tmp_path / f"out/Owner_name/{pinned}.tar.gz") as archive:
        assert {member.name.split("/")[0] for member in archive} == {f"name-{pinned}"}
        content = archive.extractfile(f"name-{pinned}/action.yml")
        assert content is not None and content.read() == b"name: pinned\n"


def test_no_pull_request_writes_what_the_runner_image_is_built_from():
    jobs = yaml.safe_load(read(".github/workflows/ci-runner-image.yml"))["jobs"]

    assert "cache-to" not in str(jobs["build"])
    assert "packages" not in str(jobs["build"].get("permissions", {}))
    assert jobs["push"]["if"] == "github.event_name != 'pull_request' && github.ref == 'refs/heads/develop'"


def test_the_runner_image_is_handed_no_copy_of_the_repository():
    """The package is public; the Dockerfile's ignore file already keeps the sources out of the build context."""
    jobs = yaml.safe_load(read(".github/workflows/ci-runner-image.yml"))["jobs"]

    builds = [s["with"] for job in jobs.values() for s in job["steps"] if "build-push-action" in s.get("uses", "")]
    assert builds
    assert [b for b in builds if "build-contexts" in b] == []


def test_the_file_service_image_is_built_on_the_debian_it_runs_on():
    built = one(r"^FROM rust:[0-9.]+-slim-([a-z]+)@sha256:[a-f0-9]{64} AS builder$", "apps/files/Dockerfile")
    runs_on = one(
        r"^FROM gcr\.io/distroless/cc-debian(\d+):nonroot@sha256:[a-f0-9]{64} AS runner$", "apps/files/Dockerfile"
    )
    assert {"bookworm": "12", "trixie": "13"}[built] == runs_on


def test_the_file_service_image_builds_on_the_toolchain_the_service_pins():
    pinned = one(r'^channel = "([0-9.]+)"$', "apps/files/rust-toolchain.toml")

    assert (
        one(r"^FROM rust:([0-9.]+)-slim-trixie@sha256:[a-f0-9]{64} AS builder$", "apps/files/Dockerfile") == pinned
    ), "move channel in apps/files/rust-toolchain.toml and the rust image in apps/files/Dockerfile together"


def test_every_base_image_of_the_file_service_is_pinned_by_digest():
    for line in read("apps/files/Dockerfile").splitlines():
        if line.startswith("FROM "):
            assert re.search(r"@sha256:[a-f0-9]{64}( AS \w+)?$", line), f"unpinned base image: {line}"


def test_the_file_service_index_is_tested_against_productions_vector_store_and_cache():
    stores = "apps/files/test-stores.yaml"
    qdrant = one(r'"qdrantImage"\) \?\? "qdrant/qdrant:v([0-9.]+)"', "deploy/pulumi/src/config/qdrant.ts")
    dragonfly = one(r'^const DRAGONFLY_IMAGE = "(\S+)";$', "deploy/pulumi/src/data/dragonfly.ts")

    assert one(r"^  image: qdrant/qdrant:v([0-9.]+)$", stores) == qdrant
    assert one(r"^    image: (\S+dragonfly\S+)$", stores) == dragonfly


def test_a_fresh_checkout_names_the_toolchains_ci_installs():
    pins = dict(line.split() for line in read(".tool-versions").splitlines() if line.strip())

    assert pins == {
        "bun": action_default("setup-bun"),
        "nodejs": read(".node-version").strip(),
        "task": action_default("setup-task"),
    }, "mise and asdf read .tool-versions in every checkout: bump it with the setup action or .node-version"
