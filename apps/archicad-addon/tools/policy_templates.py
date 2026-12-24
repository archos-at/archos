import argparse
import plistlib
import uuid
from pathlib import Path
from xml.sax.saxutils import escape
from xml.sax.saxutils import quoteattr

from machine_contract import package_id
from machine_contract import placed
from machine_contract import policy
from machine_contract import product_name

DEFINITIONS = "http://schemas.microsoft.com/GroupPolicy/2006/07/PolicyDefinitions"
LANGUAGES = ("en-US", "de-DE")
TEXTS = {
    "en-US": {
        "category": "{productName} in Archicad",
        "supported": "{productName} in Archicad, version 0.1 and later",
        "Updates": (
            "Updates",
            "How a newer version of {productName} in Archicad comes to this computer. Automatic: it installs itself"
            " while Archicad is closed. Notify: the office is told, and a person installs it. Off: nothing is"
            " fetched and nothing is said.",
            {"automatic": "Automatic", "notify": "Notify only", "off": "Off"},
        ),
        "UpdateDelayDays": (
            "Delay updates",
            "Days a version must have been out before this computer takes it by itself, from 0 to 365.",
            "Days",
        ),
        "Telemetry": (
            "Usage data",
            "What the connection reports of itself. On: how the connection is used and what failed. Errors: only"
            " what failed. Off: nothing. Never contents of a model, names or texts of a project.",
            {"on": "On", "errors": "Only errors", "off": "Off"},
        ),
    },
    "de-DE": {
        "category": "{productName} in Archicad",
        "supported": "{productName} in Archicad, ab Version 0.1",
        "Updates": (
            "Aktualisierungen",
            "Wie eine neuere Version von {productName} in Archicad auf diesen Computer kommt. Automatisch: Sie"
            " installiert sich von selbst, solange Archicad geschlossen ist. Nur melden: Das Büro erfährt davon,"
            " und eine Person installiert sie. Aus: Es wird nichts geladen und nichts gemeldet.",
            {"automatic": "Automatisch", "notify": "Nur melden", "off": "Aus"},
        ),
        "UpdateDelayDays": (
            "Aktualisierungen verzögern",
            "Tage, die eine Version erschienen sein muss, bevor dieser Computer sie von selbst übernimmt, 0 bis 365.",
            "Tage",
        ),
        "Telemetry": (
            "Nutzungsdaten",
            "Was die Verbindung über sich meldet. Ein: wie die Verbindung genutzt wird und was fehlschlug. Fehler:"
            " nur, was fehlschlug. Aus: nichts. Nie Inhalte eines Modells, Namen oder Texte eines Projekts.",
            {"on": "Ein", "errors": "Nur Fehler", "off": "Aus"},
        ),
    },
}


def template_name() -> str:
    return f"{product_name()}WorkspacePanel"


def _policy_definition(name: str, setting: dict, key: str) -> str:
    if setting["type"] == "text":
        items = "".join(
            f'<item displayName="$(string.{name}_{value})"><value><string>{escape(value)}</string></value></item>'
            for value in setting["values"]
        )
        element = f'<enum id="{name}" valueName="{name}" required="true">{items}</enum>'
    else:
        bounds = f'minValue="{setting["minimum"]}" maxValue="{setting["maximum"]}"'
        element = f'<decimal id="{name}" valueName="{name}" {bounds} required="true" />'
    return (
        f'    <policy name="{name}" class="Both" displayName="$(string.{name})" explainText="$(string.{name}_Explain)"'
        f' presentation="$(presentation.{name})" key={quoteattr(key)}>\n'
        '      <parentCategory ref="Panel" />\n      <supportedOn ref="SUPPORTED_Panel" />\n'
        f"      <elements>{element}</elements>\n    </policy>\n"
    )


def admx() -> str:
    said = policy()
    key = placed(said["windows"]["machine"]).split("\\", 1)[1]
    policies = "".join(_policy_definition(name, setting, key) for name, setting in said["settings"].items())
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        f'<policyDefinitions revision="1.0" schemaVersion="1.0" xmlns="{DEFINITIONS}">\n'
        f'  <policyNamespaces><target prefix="panel" namespace="{product_name()}.Policies.WorkspacePanel" />'
        "</policyNamespaces>\n"
        '  <resources minRequiredRevision="1.0" />\n'
        '  <supportedOn><definitions><definition name="SUPPORTED_Panel" displayName="$(string.SUPPORTED_Panel)" />'
        "</definitions></supportedOn>\n"
        '  <categories><category name="Panel" displayName="$(string.Panel)" /></categories>\n'
        f"  <policies>\n{policies}  </policies>\n</policyDefinitions>\n"
    )


def _texts_of(name: str, setting: dict, said: tuple) -> tuple[list[tuple[str, str]], str]:
    title, explain, more = said
    strings = [(name, title), (f"{name}_Explain", explain)]
    if setting["type"] == "text":
        strings += [(f"{name}_{value}", more[value]) for value in setting["values"]]
        default = setting["values"].index(setting["default"])
        shown = f'<dropdownList refId="{name}" defaultItem="{default}" noSort="true">{escape(title)}</dropdownList>'
    else:
        shown = f'<decimalTextBox refId="{name}" defaultValue="{setting["default"]}">{escape(more)}</decimalTextBox>'
    return strings, f'<presentation id="{name}">{shown}</presentation>'


def adml(language: str) -> str:
    texts = TEXTS[language]
    strings = [("Panel", texts["category"]), ("SUPPORTED_Panel", texts["supported"])]
    presentations = []
    for name, setting in policy()["settings"].items():
        more, shown = _texts_of(name, setting, texts[name])
        strings += more
        presentations.append(shown)
    table = "".join(f'      <string id="{one}">{escape(placed(text))}</string>\n' for one, text in strings)
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        f'<policyDefinitionResources revision="1.0" schemaVersion="1.0" xmlns="{DEFINITIONS}">\n'
        f"  <displayName>{escape(placed(texts['category']))}</displayName>\n  <description />\n"
        f"  <resources>\n    <stringTable>\n{table}    </stringTable>\n"
        f"    <presentationTable>{''.join(presentations)}</presentationTable>\n  </resources>\n"
        "</policyDefinitionResources>\n"
    )


def write_group_policy(folder: Path) -> None:
    """The template for Group Policy and Intune: the .admx, and an .adml for each language beside it."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{template_name()}.admx").write_text(admx(), encoding="utf-8")
    for language in LANGUAGES:
        (folder / language).mkdir(exist_ok=True)
        (folder / language / f"{template_name()}.adml").write_text(adml(language), encoding="utf-8")


def configuration_profile() -> bytes:
    """A configuration profile for the managed preferences on a Mac, with every setting at its default."""
    domain = package_id()
    settings = {name: setting["default"] for name, setting in policy()["settings"].items()}
    preferences = {
        "PayloadType": "com.apple.ManagedClient.preferences",
        "PayloadVersion": 1,
        "PayloadIdentifier": f"{domain}.policy.preferences",
        "PayloadUUID": str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{domain}.policy.preferences")).upper(),
        "PayloadDisplayName": placed("{productName} in Archicad"),
        "PayloadContent": {domain: {"Forced": [{"mcx_preference_settings": settings}]}},
    }
    profile = {
        "PayloadContent": [preferences],
        "PayloadDisplayName": placed("{productName} in Archicad: what the office's IT sets"),
        "PayloadIdentifier": f"{domain}.policy",
        "PayloadScope": "System",
        "PayloadType": "Configuration",
        "PayloadUUID": str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{domain}.policy")).upper(),
        "PayloadVersion": 1,
    }
    return plistlib.dumps(profile, sort_keys=False)


def main() -> None:
    parser = argparse.ArgumentParser(description="Writes what IT deploys the office's settings with.")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    write_group_policy(args.out / "windows")
    (args.out / "macos").mkdir(parents=True, exist_ok=True)
    (args.out / "macos" / f"{package_id()}.mobileconfig").write_bytes(configuration_profile())


if __name__ == "__main__":
    main()
