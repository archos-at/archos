import argparse
import base64
import json
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[3]
IDENTITY = REPOSITORY / "packages" / "brand" / "identity.json"
POLICY = REPOSITORY / "contracts" / "cad-machine-policy.json"
MACHINE_UPDATE = REPOSITORY / "contracts" / "cad-machine-update.json"
P256_KEY_PREFIX = base64.b64decode("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE")


def product_name() -> str:
    return json.loads(IDENTITY.read_text(encoding="utf-8"))["name"]


def package_id() -> str:
    domain = json.loads(IDENTITY.read_text(encoding="utf-8"))["domain"]
    return ".".join([*reversed(domain.split(".")), "workspace-panel"])


def placed(text: str) -> str:
    return text.replace("{productName}", product_name()).replace("{packageId}", package_id())


def policy() -> dict:
    return json.loads(POLICY.read_text(encoding="utf-8"))


def machine_update() -> dict:
    return json.loads(MACHINE_UPDATE.read_text(encoding="utf-8"))


def point_of(key: bytes) -> bytes:
    """The uncompressed point of a P-256 key in SubjectPublicKeyInfo form, the only form a release key takes."""
    if len(key) != len(P256_KEY_PREFIX) + 64 or not key.startswith(P256_KEY_PREFIX):
        raise ValueError("a release key is an uncompressed P-256 public key")
    return key[len(P256_KEY_PREFIX) :]


def public_key_from_pem(text: str) -> bytes:
    lines = [one.strip() for one in text.strip().splitlines()]
    if lines[:1] != ["-----BEGIN PUBLIC KEY-----"] or lines[-1:] != ["-----END PUBLIC KEY-----"]:
        raise ValueError("not a PEM public key")
    key = base64.b64decode("".join(lines[1:-1]), validate=True)
    point_of(key)
    return key


def release_key_argument(text: str) -> tuple[str, bytes]:
    """`<keyId>=<file>`: a key a build for tests trusts beside the pinned ones."""
    key_id, separator, file = text.partition("=")
    if not separator or not key_id or key_id in machine_update()["releaseKeys"]:
        raise argparse.ArgumentTypeError(f"a release key is <new keyId>=<PEM file>, not {text!r}")
    return key_id, public_key_from_pem(Path(file).read_text(encoding="utf-8"))


def release_keys(extra: list[tuple[str, bytes]]) -> dict[str, bytes]:
    pinned = {key_id: base64.b64decode(key) for key_id, key in machine_update()["releaseKeys"].items()}
    for key in pinned.values():
        point_of(key)
    return pinned | dict(extra)


def _constant(name: str, value: object) -> str:
    if isinstance(value, bool):
        raise TypeError(name)
    if isinstance(value, int):
        return f"public const int {name} = {value};"
    if isinstance(value, list):
        return f"public static readonly string[] {name} = {{ {', '.join(json.dumps(one) for one in value)} }};"
    return f"public const string {name} = {json.dumps(value)};"


def csharp_constants(extra_keys: list[tuple[str, bytes]]) -> dict[str, object]:
    said, update = policy(), machine_update()
    constants: dict[str, object] = {"PolicyKey": placed(said["windows"]["machine"]).split("\\", 1)[1]}
    for name, setting in said["settings"].items():
        constants[f"{name}Setting"] = name
        constants[f"{name}Default"] = setting["default"]
        if setting["type"] == "text":
            constants[f"{name}Values"] = setting["values"]
        else:
            constants[f"{name}Minimum"] = setting["minimum"]
            constants[f"{name}Maximum"] = setting["maximum"]
    keys = release_keys(extra_keys)
    constants |= {
        "OffersFolder": update["windows"]["offers"],
        "UpdaterFolder": update["windows"]["updater"],
        "UpdaterTask": placed(update["windows"]["task"]),
        "OfferMaxBytes": update["offer"]["maxBytes"],
        "OfferFreshDays": update["offer"]["freshDays"],
        "OutcomesFile": update["outcomes"]["file"],
        "OutcomesKept": update["outcomes"]["kept"],
        "ReleaseKeyIds": list(keys),
        "ReleaseKeys": [base64.b64encode(key).decode() for key in keys.values()],
    }
    return constants


def csharp(extra_keys: list[tuple[str, bytes]]) -> str:
    """What the Windows installer and its updater know of the contracts, written as code when they are built."""
    members = "\n".join(f"        {_constant(name, value)}" for name, value in csharp_constants(extra_keys).items())
    return f"namespace PanelSetup\n{{\n    internal static class Contract\n    {{\n{members}\n    }}\n}}\n"


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Writes what the Windows installer and its updater know of the contracts."
    )
    parser.add_argument("out", type=Path, help="the C# file to write")
    parser.add_argument("--release-key", type=release_key_argument, action="append", default=[], metavar="KEYID=PEM")
    args = parser.parse_args()
    args.out.write_text(csharp(args.release_key), encoding="utf-8")


if __name__ == "__main__":
    main()
