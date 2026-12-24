import base64
import hashlib
import json
import ssl
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.x509.oid import NameOID

KEY_ID = "checks-1"


class ReleaseKey:
    """A key made for the checks, signing releases as the release workflow signs them."""

    def __init__(self, key_id: str = KEY_ID) -> None:
        self.key_id = key_id
        self.private = ec.generate_private_key(ec.SECP256R1())

    @property
    def public(self) -> str:
        der = self.private.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        return base64.b64encode(der).decode()

    def sign(self, manifest: str, key_id: str | None = None) -> dict[str, str]:
        payload = manifest.encode()
        r, s = decode_dss_signature(self.private.sign(payload, ec.ECDSA(hashes.SHA256())))
        signature = r.to_bytes(32) + s.to_bytes(32)
        encoded = base64.b64encode(payload).decode(), base64.b64encode(signature).decode()
        return {"keyId": key_id or self.key_id, "payload": encoded[0], "signature": encoded[1]}


def manifest(version: str, installer: bytes = b"package", system: str = "macos", **changed: object) -> str:
    said: dict[str, object] = {
        "schema": 1,
        "version": version,
        "commit": "0" * 40,
        "publishedAt": "2026-12-24T22:00:00Z",
        "addonPipe": 1,
        "artifacts": [
            {"kind": "connector", "system": system, "file": "connector.zip", "sha256": "a" * 64, "bytes": 10},
            {
                "kind": "installer",
                "system": system,
                "file": "installer.pkg",
                "sha256": hashlib.sha256(installer).hexdigest(),
                "bytes": len(installer),
            },
        ],
    }
    artifact = said["artifacts"][1]
    for name, value in changed.items():
        target = artifact if name in ("file", "sha256", "bytes", "kind") else said
        target[name] = value
    return json.dumps(said)


def self_signed(folder: Path) -> tuple[Path, Path]:
    """A certificate for localhost and its key, for an https server the checks trust through SSL_CERT_FILE."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    now = datetime.now(UTC)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    certificate_file, key_file = folder / "localhost.pem", folder / "localhost.key"
    certificate_file.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    key_file.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    return certificate_file, key_file


@contextmanager
def https_files(files: dict[str, bytes], certificate: Path, key: Path) -> Iterator[str]:
    """Serves `files` by path over https on localhost; a path starting with /moved/ redirects to the rest."""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path.startswith("/moved/"):
                self.send_response(302)
                self.send_header("Location", self.path.removeprefix("/moved"))
                self.end_headers()
                return
            body = files.get(self.path)
            self.send_response(200 if body is not None else 404)
            self.send_header("Content-Length", str(len(body or b"")))
            self.end_headers()
            self.wfile.write(body or b"")

        def log_message(self, *_: object) -> None:
            return

    server = ThreadingHTTPServer(("localhost", 0), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certificate, key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
    try:
        yield f"https://localhost:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
