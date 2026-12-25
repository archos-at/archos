import argparse
import base64
import hashlib
import json
import os
import shutil
import stat
import sys
import zipfile
from datetime import UTC
from datetime import datetime
from pathlib import Path
from pathlib import PurePosixPath

from build_version import add_build_argument
from build_version import version_of_build

FOLDER = Path(__file__).resolve().parent.parent
REPOSITORY = FOLDER.parent.parent
RELEASE_CONTRACT = REPOSITORY / "contracts" / "cad-release.json"
PIPE_CONTRACT = REPOSITORY / "contracts" / "cad-addon-pipe.json"
ENVELOPE = "release.json"
SCHEMA = 1
PROGRAM_FOLDER = "cad-connector"
PROCESSORS = ("arm64", "x86_64")
EARLIEST_ZIP_TIME = (1980, 1, 1, 0, 0, 0)
SIGNATURE_HALF = 32
SYSTEMS = ("windows", "macos")
INSTALLER_SUFFIXES = {".exe": "windows", ".pkg": "macos"}


class NotGenuine(Exception):
    pass


def connector_archive_name(system: str, version: str) -> str:
    return f"cad-connector-{system}-{version}.zip"


def _entries(folder: Path, inside: PurePosixPath) -> list[tuple[PurePosixPath, Path]]:
    found = [(inside, folder)]
    for root, folders, files in os.walk(folder):
        here = Path(root)
        for name in sorted(folders) + sorted(files):
            found.append((inside / here.relative_to(folder).as_posix() / name, here / name))
        folders[:] = [name for name in sorted(folders) if not (here / name).is_symlink()]
    return sorted({str(name): (name, path) for name, path in found}.values(), key=lambda one: str(one[0]))


def _zip_entry(name: PurePosixPath, path: Path) -> tuple[zipfile.ZipInfo, bytes]:
    if path.is_symlink():
        mode, data, label = stat.S_IFLNK | 0o777, os.readlink(path).encode(), str(name)
    elif path.is_dir():
        mode, data, label = stat.S_IFDIR | 0o755, b"", f"{name}/"
    else:
        executable = os.access(path, os.X_OK) and sys.platform != "win32"
        mode, data, label = stat.S_IFREG | (0o755 if executable else 0o644), path.read_bytes(), str(name)
    entry = zipfile.ZipInfo(label, date_time=EARLIEST_ZIP_TIME)
    entry.external_attr = mode << 16
    entry.create_system = 3
    entry.compress_type = zipfile.ZIP_STORED if path.is_dir() or path.is_symlink() else zipfile.ZIP_DEFLATED
    return entry, data


def pack_connector(system: str, folder: Path, archive: Path) -> Path:
    """Windows: the frozen connector folder at the root. macOS: one folder per processor, links and modes kept."""
    if system == "windows":
        parts = [(PurePosixPath(PROGRAM_FOLDER), folder)]
    else:
        parts = [(PurePosixPath(one, PROGRAM_FOLDER), folder / one / PROGRAM_FOLDER) for one in PROCESSORS]
    archive.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive, "w") as packed:
        for inside, source in parts:
            if not source.is_dir():
                raise SystemExit(f"{source} is not a folder")
            for name, path in _entries(source, inside):
                entry, data = _zip_entry(name, path)
                packed.writestr(entry, data)
    return archive


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while chunk := file.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def kind_of(path: Path) -> tuple[str, str] | None:
    if path.suffix in INSTALLER_SUFFIXES:
        return "installer", INSTALLER_SUFFIXES[path.suffix]
    system = next((one for one in SYSTEMS if path.name == connector_archive_name(one, path.stem.split("-")[-1])), None)
    return ("connector", system) if system else None


def artifacts_in(folder: Path) -> list[dict]:
    found = []
    for path in sorted(folder.iterdir()):
        kind = kind_of(path) if path.is_file() else None
        if kind is not None:
            size = path.stat().st_size
            found.append(
                {"kind": kind[0], "system": kind[1], "file": path.name, "sha256": sha256_of(path), "bytes": size}
            )
    named = sorted((one["kind"], one["system"]) for one in found)
    if named != sorted((kind, system) for kind in ("installer", "connector") for system in SYSTEMS):
        raise SystemExit(f"{folder} must hold one installer and one connector archive for each system, not {named}")
    return found


def manifest_of(version: str, commit: str, published_at: str, artifacts: list[dict]) -> dict:
    pipe = json.loads(PIPE_CONTRACT.read_text(encoding="utf-8"))["version"]
    return {
        "schema": SCHEMA,
        "version": version,
        "commit": commit,
        "publishedAt": published_at,
        "addonPipe": pipe,
        "artifacts": artifacts,
    }


def signed(manifest: dict, key_id: str, private_pem: bytes) -> dict:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
    from cryptography.hazmat.primitives.serialization import load_pem_private_key

    key = load_pem_private_key(private_pem, password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
        raise SystemExit("the signing key is not a P-256 key")
    payload = json.dumps(manifest, indent=2).encode()
    r, s = decode_dss_signature(key.sign(payload, ec.ECDSA(hashes.SHA256())))
    signature = r.to_bytes(SIGNATURE_HALF, "big") + s.to_bytes(SIGNATURE_HALF, "big")
    return {
        "keyId": key_id,
        "payload": base64.b64encode(payload).decode(),
        "signature": base64.b64encode(signature).decode(),
    }


def verified(envelope: dict, keys: dict[str, str]) -> dict:
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
    from cryptography.hazmat.primitives.serialization import load_pem_public_key

    if envelope.get("keyId") not in keys:
        raise NotGenuine(f"the key {envelope.get('keyId')!r} is not pinned")
    payload = base64.b64decode(envelope["payload"], validate=True)
    signature = base64.b64decode(envelope["signature"], validate=True)
    if len(signature) != 2 * SIGNATURE_HALF:
        raise NotGenuine("the signature is not 64 bytes")
    der = encode_dss_signature(int.from_bytes(signature[:SIGNATURE_HALF]), int.from_bytes(signature[SIGNATURE_HALF:]))
    try:
        load_pem_public_key(keys[envelope["keyId"]].encode()).verify(der, payload, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature as error:
        raise NotGenuine("the signature does not match the payload") from error
    manifest = json.loads(payload)
    if manifest.get("schema") != SCHEMA:
        raise NotGenuine("the manifest is not schema 1")
    return manifest


def checked(folder: Path, keys: dict[str, str]) -> dict:
    """The manifest of the release in the folder, once its signature and every file it names hold."""
    manifest = verified(json.loads((folder / ENVELOPE).read_text(encoding="utf-8")), keys)
    for artifact in manifest["artifacts"]:
        path = folder / artifact["file"]
        if PurePosixPath(artifact["file"]).name != artifact["file"] or not path.is_file():
            raise NotGenuine(f"{artifact['file']} is not in the folder")
        if path.stat().st_size != artifact["bytes"] or sha256_of(path) != artifact["sha256"]:
            raise NotGenuine(f"{artifact['file']} is not the file the manifest names")
    return manifest


def pinned_keys() -> dict[str, str]:
    return json.loads(RELEASE_CONTRACT.read_text(encoding="utf-8"))["keys"]


def placed_name(path: Path, base: Path) -> str:
    """A file the build put into folders of marks, such as development/unsigned, under one name that keeps them."""
    marks = [part for part in path.relative_to(base).parent.parts for part in part.split("-") if part]
    return "-".join([*marks, path.name])


def made_key(private_out: Path) -> str:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    # nosemgrep: python.cryptography.security.insufficient-ec-key-size.insufficient-ec-key-size
    key = ec.generate_private_key(ec.SECP256R1())
    private_out.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    private_out.chmod(0o600)
    public = key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    return public.decode()


def _now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _pack(args: argparse.Namespace) -> None:
    version = version_of_build(json.loads((FOLDER / "addon.json").read_text(encoding="utf-8"))["version"], args.build)
    print(pack_connector(args.system, args.folder, args.into / connector_archive_name(args.system, version)))


def _place(args: argparse.Namespace) -> None:
    args.into.mkdir(parents=True, exist_ok=True)
    for path in args.files:
        target = args.into / placed_name(path.resolve(), args.base.resolve())
        shutil.copyfile(path, target)
        print(target)


def _sign(args: argparse.Namespace) -> None:
    version = version_of_build(json.loads((FOLDER / "addon.json").read_text(encoding="utf-8"))["version"], args.build)
    manifest = manifest_of(version, args.commit, args.published_at or _now(), artifacts_in(args.folder))
    envelope = signed(manifest, args.key_id, args.key_file.read_bytes())
    (args.folder / ENVELOPE).write_text(json.dumps(envelope, indent=2) + "\n", encoding="utf-8")
    print(f"signed {version} with {args.key_id}")


def _check(args: argparse.Namespace) -> None:
    keys = {args.key_id: args.public_key_file.read_text(encoding="utf-8")} if args.public_key_file else pinned_keys()
    try:
        manifest = checked(args.folder, keys)
    except NotGenuine as error:
        raise SystemExit(f"the release is not genuine: {error}") from error
    print(f"{manifest['version']} holds: {', '.join(one['file'] for one in manifest['artifacts'])}")


def _make_key(args: argparse.Namespace) -> None:
    print(made_key(args.private_out), end="")


def main(arguments: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Makes the signed release of a build: release.json beside its files.")
    actions = parser.add_subparsers(required=True, metavar="command")
    pack = actions.add_parser("pack-connector", help="pack the frozen connector of a system into its archive")
    pack.add_argument("--system", choices=["windows", "macos"], required=True)
    pack.add_argument(
        "--folder", type=Path, required=True, help="Windows: cad-connector; macOS: holds arm64/ and x86_64/"
    )
    pack.add_argument("--into", type=Path, required=True)
    add_build_argument(pack)
    pack.set_defaults(action=_pack)
    place = actions.add_parser(
        "place", help="copy installers into the release folder, their folders' marks in the name"
    )
    place.add_argument("files", type=Path, nargs="+")
    place.add_argument("--base", type=Path, required=True)
    place.add_argument("--into", type=Path, required=True)
    place.set_defaults(action=_place)
    sign = actions.add_parser("sign", help="write release.json for the files in the folder")
    sign.add_argument("--folder", type=Path, required=True)
    sign.add_argument("--commit", required=True)
    sign.add_argument("--key-id", required=True)
    sign.add_argument("--key-file", type=Path, required=True, help="the private key, PEM")
    sign.add_argument("--published-at", help="when the release is out, ISO 8601 in UTC; now when left out")
    add_build_argument(sign)
    sign.set_defaults(action=_sign)
    check = actions.add_parser("check", help="verify release.json and every file it names")
    check.add_argument("--folder", type=Path, required=True)
    check.add_argument("--key-id", default="")
    check.add_argument("--public-key-file", type=Path, help="trust this key instead of the pinned ones")
    check.set_defaults(action=_check)
    make_key = actions.add_parser("make-key", help="make a signing key for a build that may not use the release's")
    make_key.add_argument("--private-out", type=Path, required=True)
    make_key.set_defaults(action=_make_key)
    args = parser.parse_args(arguments)
    args.action(args)


if __name__ == "__main__":
    main()
