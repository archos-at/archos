#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

REFERENCE = re.compile(r"^(?P<host>[^/]+)/(?P<repository>[^:@]+):(?P<tag>[^@]+)@(?P<digest>sha256:[0-9a-f]{64})$")
MANIFESTS = ",".join(
    f"application/vnd.{kind}+json"
    for kind in (
        "oci.image.index.v1",
        "oci.image.manifest.v1",
        "docker.distribution.manifest.list.v2",
        "docker.distribution.manifest.v2",
    )
)
PLATFORM = {"architecture": "amd64", "os": "linux"}
DESCRIPTION = (
    "Files out of an image pinned by digest, for a runner with no daemon to run it. Each prefix is a file "
    "or a directory of the image, taken from the largest layer that holds it, so name one that a single "
    "build step wrote. Every manifest and layer is held to its sha256, which starts at the pin."
)


def fetch(url: str, headers: dict[str, str]):
    request = urllib.request.Request(url, headers=headers)
    # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
    return urllib.request.urlopen(request, timeout=300)  # noqa: S310 - https, the pinned registry


class Registry:
    def __init__(self, host: str, repository: str) -> None:
        self.base = f"https://{host}/v2/{repository}"
        with fetch(f"https://{host}/token?scope=repository:{repository}:pull", {}) as answer:
            self.headers = {"Authorization": f"Bearer {json.load(answer)['token']}", "Accept": MANIFESTS}

    def open(self, path: str):
        return fetch(f"{self.base}/{path}", self.headers)

    def manifest(self, reference: str) -> tuple[dict, str]:
        with self.open(f"manifests/{reference}") as answer:
            body = answer.read()
        digest = f"sha256:{hashlib.sha256(body).hexdigest()}"
        if reference.startswith("sha256:") and digest != reference:
            sys.exit(f"the manifest of {reference} has the digest {digest}")
        return json.loads(body), digest

    def blob(self, digest: str, into) -> None:
        seen = hashlib.sha256()
        with self.open(f"blobs/{digest}") as answer:
            while chunk := answer.read(1 << 20):
                seen.update(chunk)
                into.write(chunk)
        if f"sha256:{seen.hexdigest()}" != digest:
            sys.exit(f"the layer {digest} does not match its digest")


def layers_of(registry: Registry, digest: str) -> list[dict]:
    manifest, _ = registry.manifest(digest)
    if "manifests" in manifest:
        entry = next(m for m in manifest["manifests"] if PLATFORM.items() <= m.get("platform", {}).items())
        manifest, _ = registry.manifest(entry["digest"])
    return sorted(manifest["layers"], key=lambda layer: layer["size"], reverse=True)


def within(name: str, prefix: str) -> bool:
    name, prefix = name.removeprefix("./").strip("/"), prefix.strip("/")
    return name == prefix or name.startswith(f"{prefix}/")


def extract(archive: Path, prefixes: list[str], dest: Path) -> set[str]:
    found = set()
    with tarfile.open(archive, "r:*") as tar:
        for member in tar:
            prefix = next((p for p in prefixes if within(member.name, p)), None)
            if prefix is None or member.isdir():
                continue
            tar.extract(member, dest, filter="data")
            found.add(prefix)
    return found


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("--tag-names-digest", action="store_true", help="the tag must still name the digest")
    parser.add_argument("image", help="REGISTRY/REPOSITORY:TAG@sha256:DIGEST")
    parser.add_argument("dest", type=Path)
    parser.add_argument("prefix", nargs="+")
    args = parser.parse_args(argv)
    reference = REFERENCE.match(args.image)
    if reference is None:
        parser.error(f"{args.image} is not REGISTRY/REPOSITORY:TAG@sha256:DIGEST")
    registry = Registry(reference["host"], reference["repository"])
    if args.tag_names_digest and (named := registry.manifest(reference["tag"])[1]) != reference["digest"]:
        sys.exit(f"the tag {reference['tag']} names {named}, not the pinned {reference['digest']}: move both")
    dest, missing = args.dest, list(args.prefix)
    dest.mkdir(parents=True, exist_ok=True)
    for layer in layers_of(registry, reference["digest"]):
        if not missing:
            break
        with tempfile.NamedTemporaryFile(dir=dest, suffix=".layer") as archive:
            registry.blob(layer["digest"], archive)
            archive.flush()
            for prefix in extract(Path(archive.name), missing, dest):
                missing.remove(prefix)
    if missing:
        sys.exit(f"{args.image} holds none of {missing}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
