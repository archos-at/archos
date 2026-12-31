"""ci/pull_turbopack_cache.sh, run against a stand-in registry: a fake `curl` on PATH."""

import hashlib
import json
import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "ci" / "pull_turbopack_cache.sh"
PAGE = "turbopack/v1/page.meta"
FAKE_CURL = """#!/usr/bin/env python3
import json, os, sys

args, url, out, byte_range, redirect = sys.argv[1:], None, None, None, False
while args:
    arg = args.pop(0)
    if arg == "-o":
        out = args.pop(0)
    elif arg == "-r":
        byte_range = args.pop(0)
    elif arg == "-w":
        redirect = "redirect_url" in args.pop(0)
    elif arg == "-K":
        args.pop(0)
        config = sys.stdin.read()
        if config.startswith("url = "):
            url = config.split('"')[1]
    elif arg.startswith("http"):
        url = arg
    elif arg in ("-H", "--retry", "--max-time"):
        args.pop(0)

blob = open(os.environ["BLOB"], "rb").read()
with open(os.environ["CALLS"], "a") as calls:
    calls.write(json.dumps({"url": url, "range": byte_range}) + "\\n")

if "/token?" in url:
    sys.stdout.write(json.dumps({"token": "t"}))
elif url.endswith("/manifests/next-cache"):
    layer = {"digest": os.environ["DIGEST"], "size": len(blob)}
    sys.stdout.write(json.dumps({"layers": [layer]}))
elif redirect:
    sys.stdout.write("https://blobs.invalid/layer")
else:
    if byte_range:
        first, last = (int(end) for end in byte_range.split("-"))
        blob = blob[first : last + 1]
        if os.environ.get("CORRUPT") and first == 0:
            blob = b"x" + blob[1:]
    if out:
        open(out, "wb").write(blob)
    else:
        sys.stdout.buffer.write(blob)
"""


def pull(tmp_path: Path, **environment: str) -> tuple[subprocess.CompletedProcess[str], list[dict]]:
    compiled = tmp_path / "compiled" / PAGE
    compiled.parent.mkdir(parents=True)
    compiled.write_bytes(os.urandom(4096))
    blob = tmp_path / "layer.tar.zst"
    subprocess.run(["tar", "--zstd", "-cf", blob, "-C", tmp_path / "compiled", "turbopack"], check=True)

    checkout = tmp_path / "checkout"
    (checkout / "ci").mkdir(parents=True)
    (checkout / "ci" / "image_inputs.py").write_text("print('frontend-repository')\n", encoding="utf-8")
    fake = tmp_path / "bin" / "curl"
    fake.parent.mkdir()
    fake.write_text(FAKE_CURL, encoding="utf-8")
    fake.chmod(0o755)
    calls = tmp_path / "calls.jsonl"
    env = {
        "PATH": f"{fake.parent}{os.pathsep}{os.environ['PATH']}",
        "REGISTRY": "registry.invalid/owner",
        "GHCR_TOKEN": "token",
        "BLOB": str(blob),
        "DIGEST": "sha256:" + hashlib.sha256(blob.read_bytes()).hexdigest(),
        "CALLS": str(calls),
        **environment,
    }
    result = subprocess.run(["bash", SCRIPT], cwd=checkout, env=env, capture_output=True, text=True, check=False)
    return result, [json.loads(line) for line in calls.read_text(encoding="utf-8").splitlines()]


def restored(tmp_path: Path) -> Path:
    return tmp_path / "checkout" / "apps" / "workspace" / ".next" / "cache" / PAGE


@pytest.mark.parametrize(("environment", "ranges"), [({}, 0), ({"FETCH_PARTS": "1"}, 0), ({"FETCH_PARTS": "3"}, 3)])
def test_the_cache_arrives_whole_in_one_stream_or_in_ranges(tmp_path, environment, ranges):
    result, calls = pull(tmp_path, **environment)

    assert result.returncode == 0, result.stderr
    assert restored(tmp_path).read_bytes() == (tmp_path / "compiled" / PAGE).read_bytes()
    assert len([call for call in calls if call["range"]]) == ranges


def test_a_layer_that_does_not_match_its_digest_is_not_unpacked(tmp_path):
    result, _ = pull(tmp_path, FETCH_PARTS="3", CORRUPT="1")

    assert result.returncode != 0
    assert not restored(tmp_path).exists()
