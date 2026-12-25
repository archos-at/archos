import argparse
import base64
import hashlib
import json
import os
import shutil
import ssl
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler
from http.server import ThreadingHTTPServer
from pathlib import Path

PUBLISHED_AT = "2026-12-24T22:00:00Z"
GIT_OPENSSL = Path(os.environ.get("PROGRAMFILES", r"C:\Program Files")) / "Git" / "usr" / "bin" / "openssl.exe"


def openssl(*arguments: str | Path, given: bytes | None = None) -> bytes:
    program = shutil.which("openssl") or str(GIT_OPENSSL)
    return subprocess.run([program, *map(str, arguments)], input=given, check=True, capture_output=True).stdout


def make_key(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    openssl("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", folder / "release.key")
    openssl("ec", "-in", folder / "release.key", "-pubout", "-out", folder / "release.pub")


LOCALHOST = """[req]
prompt = no
distinguished_name = name
x509_extensions = extensions
[name]
CN = localhost
[extensions]
basicConstraints = critical, CA:TRUE
keyUsage = critical, digitalSignature, keyEncipherment, keyCertSign
extendedKeyUsage = serverAuth
subjectAltName = DNS:localhost
"""


def make_certificate(folder: Path) -> None:
    """A certificate for localhost that is its own authority, written as LibreSSL and OpenSSL both read it."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "localhost.cnf").write_text(LOCALHOST, encoding="utf-8")
    openssl(
        "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "2", "-config", folder / "localhost.cnf",
        "-keyout", folder / "localhost.key", "-out", folder / "localhost.pem",
    )  # fmt: skip


def p1363(der: bytes) -> bytes:
    """r||s of a DER ECDSA signature, as the updater takes it."""
    if der[0] != 0x30:
        raise ValueError("not a DER signature")
    at = 2 if der[1] < 0x80 else 2 + (der[1] & 0x7F)
    parts = []
    for _ in range(2):
        if der[at] != 0x02:
            raise ValueError("not a DER integer")
        length = der[at + 1]
        parts.append(int.from_bytes(der[at + 2 : at + 2 + length]).to_bytes(32))
        at += 2 + length
    return b"".join(parts)


def envelope(key: Path, key_id: str, manifest: dict) -> dict:
    payload = json.dumps(manifest).encode()
    signature = p1363(openssl("dgst", "-sha256", "-sign", key, given=payload))
    return {
        "keyId": key_id,
        "payload": base64.b64encode(payload).decode(),
        "signature": base64.b64encode(signature).decode(),
    }


def manifest(version: str, installer: Path, system: str, sha256: str | None, published_at: str) -> dict:
    data = installer.read_bytes()
    artifact = {
        "kind": "installer",
        "system": system,
        "file": installer.name,
        "sha256": sha256 or hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
    }
    return {
        "schema": 1,
        "version": version,
        "commit": "0" * 40,
        "publishedAt": published_at,
        "addonPipe": 1,
        "artifacts": [artifact],
    }


def write_offer(given: argparse.Namespace) -> None:
    said = manifest(given.version, given.installer, given.system, given.sha256, given.published_at)
    offer = {
        "release": envelope(given.key, given.key_id, said),
        "installer": given.address,
        "withdrawn": given.withdrawn,
    }
    given.out.write_text(json.dumps(offer), encoding="utf-8")


def serve(given: argparse.Namespace) -> None:
    handler = partial(SimpleHTTPRequestHandler, directory=str(given.folder))
    server = ThreadingHTTPServer(("localhost", given.port), handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(given.certificate, given.private_key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Signed releases for the updater tests, as the release workflow signs them."
    )
    commands = parser.add_subparsers(required=True, dest="command")
    key = commands.add_parser("key", help="a release key: release.key and release.pub")
    key.add_argument("--out", type=Path, required=True)
    certificate = commands.add_parser("certificate", help="localhost.pem and localhost.key")
    certificate.add_argument("--out", type=Path, required=True)
    offer = commands.add_parser("offer", help="an offer as a person's connector leaves it")
    offer.add_argument("--key", type=Path, required=True)
    offer.add_argument("--key-id", required=True)
    offer.add_argument("--version", required=True)
    offer.add_argument("--installer", type=Path, required=True)
    offer.add_argument("--system", choices=["windows", "macos"], required=True)
    offer.add_argument("--address", required=True)
    offer.add_argument("--sha256", help="another checksum than the installer's, to tamper with it")
    offer.add_argument("--published-at", default=PUBLISHED_AT)
    offer.add_argument("--withdrawn", action="append", default=[])
    offer.add_argument("--out", type=Path, required=True)
    served = commands.add_parser("serve", help="serves a folder over https on localhost")
    served.add_argument("--folder", type=Path, required=True)
    served.add_argument("--certificate", type=Path, required=True)
    served.add_argument("--private-key", type=Path, required=True)
    served.add_argument("--port", type=int, required=True)
    given = parser.parse_args()
    if given.command == "key":
        make_key(given.out)
    elif given.command == "certificate":
        make_certificate(given.out)
    elif given.command == "offer":
        write_offer(given)
    else:
        serve(given)


if __name__ == "__main__":
    main()
