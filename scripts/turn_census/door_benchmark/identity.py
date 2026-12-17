from __future__ import annotations

import argparse
import datetime as dt
import ipaddress
import json
import ssl
import time
from http.server import BaseHTTPRequestHandler
from http.server import ThreadingHTTPServer
from pathlib import Path

import jwt
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

SIGNING_KEY = "workos-signing-key.json"
CERTIFICATE = "door-identity.pem"
CERTIFICATE_KEY = "door-identity.key"
JWKS_PATH = "/oauth2/jwks"
VALID_FOR = dt.timedelta(days=365)
TOKEN_SECONDS = 24 * 3600


def write_certificate(directory: Path) -> Path:
    path = directory / CERTIFICATE
    if path.exists():
        return path
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "localhost")])
    names = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
    now = dt.datetime.now(dt.UTC)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(days=1))
        .not_valid_after(now + VALID_FOR)
        .add_extension(x509.SubjectAlternativeName(names), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .sign(key, hashes.SHA256())
    )
    private = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    secret = directory / CERTIFICATE_KEY
    secret.touch(mode=0o600)
    secret.write_bytes(private)
    path.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    return path


def signing_key(directory: Path) -> dict[str, str]:
    return json.loads((directory / SIGNING_KEY).read_text(encoding="utf-8"))


def mint(directory: Path, *, issuer: str, audience: str, user: str, office: str) -> str:
    key = signing_key(directory)
    now = int(time.time())
    claims = {
        "iss": issuer,
        "aud": audience,
        "sub": user,
        "org_id": office,
        "client_id": "door-benchmark",
        "scope": "openid profile email offline_access",
        "iat": now,
        "exp": now + TOKEN_SECONDS,
    }
    return jwt.encode(claims, jwt.PyJWK(key).key, algorithm="RS256", headers={"kid": key["kid"]})


def serve(directory: Path, port: int) -> None:
    class Keys(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            found = self.path == JWKS_PATH and (directory / SIGNING_KEY).exists()
            public = {}
            if found:
                key = signing_key(directory)
                public = {"keys": [{name: key[name] for name in ("kty", "n", "e", "kid", "alg", "use")}]}
            body = json.dumps(public).encode()
            self.send_response(200 if found else 404)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    server = ThreadingHTTPServer(("127.0.0.1", port), Keys)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(directory / CERTIFICATE, directory / CERTIFICATE_KEY)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    server.serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(description="The key set the local office's door checks a client's token against.")
    parser.add_argument("directory", type=Path)
    parser.add_argument("--serve", type=int, metavar="PORT")
    args = parser.parse_args()
    write_certificate(args.directory)
    if args.serve:
        serve(args.directory, args.serve)


if __name__ == "__main__":
    main()
