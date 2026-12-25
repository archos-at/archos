import json
import logging
import platform
import re
import subprocess
from collections.abc import Mapping
from pathlib import Path

log = logging.getLogger(__name__)
WINDOWS_KEY = r"HARDWARE\DESCRIPTION\System\BIOS"
WINDOWS_NAMES = {"maker": "SystemManufacturer", "product": "SystemProductName", "version": "SystemVersion"}
LINUX_FOLDER = Path("/sys/class/dmi/id")
LINUX_NAMES = {"maker": "sys_vendor", "product": "product_name", "version": "product_version"}
MAC_PROFILE = ("/usr/sbin/system_profiler", "-json", "SPHardwareDataType")
LONGEST = 120
ORDER_NUMBER = re.compile(r"^[0-9A-Z]{6,}$")
NOTHING_SAID = re.compile(
    r"o\.?e\.?m|default string|^system |not (applicable|specified)|^none$|^[\d. ]*$", re.IGNORECASE
)
COMPANY_FORM = re.compile(r",?\s+(inc|corp|corporation|gmbh|co|ltd|computer)\b\.?.*$", re.IGNORECASE)


def device_model() -> str | None:
    """What the maker calls this computer, as its person would. None where the maker left it blank."""
    try:
        system = platform.system()
        if system == "Darwin":
            return _mac_model()
        return named(_windows_facts() if system == "Windows" else _linux_facts())
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError) as error:
        log.info("The model of this computer could not be read (%s).", type(error).__name__)
        return None


def named(facts: Mapping[str, str]) -> str | None:
    said = {name: " ".join(text.split()) for name, text in facts.items()}
    said = {name: text for name, text in said.items() if text and not NOTHING_SAID.search(text)}
    product = said.get("product")
    if product is None or ORDER_NUMBER.match(product):
        product = said.get("version", product)
    if product is None:
        return None
    maker = COMPANY_FORM.sub("", said.get("maker", ""))
    if maker.isupper() and len(maker) > 4:
        maker = maker.title()
    whole = product if product.lower().startswith(maker.lower()) else f"{maker} {product}"
    return whole[:LONGEST].strip()


def _windows_facts() -> dict[str, str]:
    import winreg

    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, WINDOWS_KEY) as key:
        return {name: _registry_text(winreg, key, value) for name, value in WINDOWS_NAMES.items()}


def _registry_text(winreg, key, value: str) -> str:
    try:
        return str(winreg.QueryValueEx(key, value)[0])
    except FileNotFoundError:
        return ""


def _linux_facts() -> dict[str, str]:
    files = {name: LINUX_FOLDER / file for name, file in LINUX_NAMES.items()}
    return {name: path.read_text(encoding="utf-8") for name, path in files.items() if path.exists()}


def _mac_model() -> str | None:
    said = subprocess.run(MAC_PROFILE, capture_output=True, text=True, timeout=5, check=True).stdout
    return str(json.loads(said)["SPHardwareDataType"][0]["machine_name"])[:LONGEST] or None
