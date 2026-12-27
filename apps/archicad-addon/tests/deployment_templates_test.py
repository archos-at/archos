"""The templates IT deploys the office's settings with say exactly what the policy contract says, in every language."""

import plistlib
import re
import sys
from pathlib import Path
from xml.etree import ElementTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from machine_contract import package_id  # noqa: E402
from machine_contract import placed  # noqa: E402
from machine_contract import policy  # noqa: E402
from policy_templates import LANGUAGES  # noqa: E402
from policy_templates import adml  # noqa: E402
from policy_templates import admx  # noqa: E402
from policy_templates import configuration_profile  # noqa: E402

NAMESPACE = {"p": "http://schemas.microsoft.com/GroupPolicy/2006/07/PolicyDefinitions"}


def check(holds: bool, what: str) -> None:
    if not holds:
        raise SystemExit(f"FAILED: {what}")
    print(f"ok: {what}")


def check_definitions(definitions: ElementTree.Element, said: dict) -> None:
    key = placed(said["windows"]["machine"]).split("\\", 1)[1]
    policies = {one.get("name"): one for one in definitions.iterfind("p:policies/p:policy", NAMESPACE)}
    check(set(policies) == set(said["settings"]), f"the .admx holds every setting and no other: {sorted(policies)}")
    for name, setting in said["settings"].items():
        defined = policies[name]
        check(defined.get("key") == key, f"{name} is written where the contract reads it: {key}")
        check(defined.get("class") == "Both", f"{name} is set for a computer or a person")
        if setting["type"] == "text":
            values = [
                one.findtext("p:value/p:string", namespaces=NAMESPACE)
                for one in defined.iterfind(".//p:item", NAMESPACE)
            ]
            check(values == setting["values"], f"{name} offers exactly {setting['values']}")
            check(defined.find("p:elements/p:enum", NAMESPACE).get("valueName") == name, f"{name} is its value's name")
        else:
            number = defined.find("p:elements/p:decimal", NAMESPACE)
            bounds = (int(number.get("minValue")), int(number.get("maxValue")))
            check(
                bounds == (setting["minimum"], setting["maximum"]),
                f"{name} takes {setting['minimum']} to {setting['maximum']}",
            )
            check(number.get("valueName") == name, f"{name} is its value's name, a REG_DWORD")


def check_resources(language: str, wanted: set[str], said: dict) -> dict[str, str]:
    resources = ElementTree.fromstring(adml(language))
    strings = {one.get("id"): one.text or "" for one in resources.iterfind(".//p:stringTable/p:string", NAMESPACE)}
    shown = {one.get("id"): one for one in resources.iterfind(".//p:presentationTable/p:presentation", NAMESPACE)}
    check(wanted <= set(strings), f"{language}: every text the .admx names is there: {sorted(wanted - set(strings))}")
    check(
        all(text.strip() and "{" not in text for text in strings.values()), f"{language}: no text is empty or unplaced"
    )
    check(set(shown) == set(said["settings"]), f"{language}: every setting has its page")
    for name, setting in said["settings"].items():
        if setting["type"] == "text":
            default = int(shown[name].find("p:dropdownList", NAMESPACE).get("defaultItem"))
            check(
                setting["values"][default] == setting["default"], f"{language}: {name} starts at {setting['default']}"
            )
        else:
            default = int(shown[name].find("p:decimalTextBox", NAMESPACE).get("defaultValue"))
            check(default == setting["default"], f"{language}: {name} starts at {setting['default']}")
    return strings


def check_group_policy(said: dict) -> None:
    written = admx()
    check_definitions(ElementTree.fromstring(written), said)
    wanted = set(re.findall(r"\$\(string\.([A-Za-z0-9_]+)\)", written))
    texts = {language: check_resources(language, wanted, said) for language in LANGUAGES}
    english, german = texts["en-US"], texts["de-DE"]
    check(english.keys() == german.keys(), "English and German say the same things")
    translated = [one for one in english if one.endswith("_Explain") and english[one] == german[one]]
    check(translated == [], f"and the German is German: {translated}")


def check_configuration_profile(said: dict) -> None:
    profile = plistlib.loads(configuration_profile())
    check(profile["PayloadScope"] == "System", "the profile is for the computer")
    preferences = profile["PayloadContent"][0]
    check(preferences["PayloadType"] == "com.apple.ManagedClient.preferences", "it sets managed preferences")
    domain = placed(said["macos"]["domain"])
    check(domain == package_id() and list(preferences["PayloadContent"]) == [domain], f"in the domain {domain}")
    settings = preferences["PayloadContent"][domain]["Forced"][0]["mcx_preference_settings"]
    defaults = {name: setting["default"] for name, setting in said["settings"].items()}
    check(settings == defaults, f"with every setting at its default: {settings}")
    typed = {"text": str, "number": int}
    check(all(type(settings[name]) is typed[one["type"]] for name, one in said["settings"].items()), "of its type")


def main() -> None:
    said = policy()
    check_group_policy(said)
    check_configuration_profile(said)
    print("deployment templates: passed")


if __name__ == "__main__":
    main()
