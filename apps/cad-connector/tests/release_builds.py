import json
import sys
from dataclasses import dataclass
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from cad_connector.staged_versions import BUILD_NUMBER, program_name
from contract import REPOSITORY

sys.path.insert(0, str(REPOSITORY / "apps" / "archicad-addon" / "tools"))
import release as tool  # noqa: E402

KEY_ID = "cad-release-test"
COMMIT = "0123456789abcdef0123456789abcdef01234567"
PUBLISHED = "2026-12-01T08:00:00Z"


@dataclass(frozen=True)
class SigningKey:
    private_pem: bytes
    public_pem: str

    @staticmethod
    def made() -> "SigningKey":
        key = ec.generate_private_key(ec.SECP256R1())
        private = key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
        public = key.public_key().public_bytes(
            serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        return SigningKey(private, public.decode())

    def trusted_in(self, folder: Path, key_id: str = KEY_ID) -> Path:
        path = folder / "release-keys.json"
        path.write_text(json.dumps({key_id: self.public_pem}), encoding="utf-8")
        return path


def frozen_connector(folder: Path, build: int) -> Path:
    """A folder shaped as PyInstaller leaves the connector: its program, a library behind a link, the build number."""
    program = folder / "cad-connector" / program_name()
    program.parent.mkdir(parents=True)
    program.write_text("#!/bin/sh\necho connector\n", encoding="utf-8")
    program.chmod(0o755)
    numbered = folder.joinpath("cad-connector", *BUILD_NUMBER)
    numbered.parent.mkdir(parents=True)
    numbered.write_text(str(build), encoding="utf-8")
    library = numbered.parent.parent / "libconnector.so.1"
    library.write_bytes(b"\x7fELF" + bytes(range(256)) * 64)
    if sys.platform != "win32":
        (library.parent / "libconnector.so").symlink_to(library.name)
    return folder / "cad-connector"


def connector_release(
    folder: Path, version: str, key: SigningKey, system: str = "linux", key_id: str = KEY_ID, **changed: object
) -> tuple[dict, Path]:
    """The envelope and the archive of a release of one connector, made with the build's own tool."""
    built = frozen_connector(folder / "built", int(version.split(".")[-1]))
    archive = tool.pack_connector("windows", built, folder / tool.connector_archive_name(system, version))
    artifact = {
        "kind": "connector",
        "system": system,
        "file": archive.name,
        "sha256": tool.sha256_of(archive),
        "bytes": archive.stat().st_size,
    }
    manifest = tool.manifest_of(version, COMMIT, PUBLISHED, [artifact]) | changed
    return tool.signed(manifest, key_id, key.private_pem), archive
