import json
import re
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent
CONTRACTS = FOLDER.parent.parent / "contracts"
CONTRACT = json.loads((CONTRACTS / "cad-install-outcome.json").read_text(encoding="utf-8"))
POLICY = json.loads((CONTRACTS / "cad-machine-policy.json").read_text(encoding="utf-8"))
WINDOWS = FOLDER / "installer" / "windows" / "engine"
MACOS = FOLDER / "installer" / "macos"


def check(holds: bool, what: str) -> None:
    if not holds:
        raise SystemExit(f"FAILED: {what}")
    print(f"ok: {what}")


def snake(name: str) -> str:
    return re.sub(r"(?<=.)([A-Z])", r"_\1", name).lower()


def not_recorded() -> set[str]:
    text = (WINDOWS / "InstallRecord.cs").read_text(encoding="utf-8")
    skipped = re.search(r"Outcome\[\] NotRecorded = \{([^}]*)\}", text)
    assert skipped, "InstallRecord.cs names the runs it does not record"
    return {snake(one.strip().removeprefix("Outcome.")) for one in skipped.group(1).split(",") if one.strip()}


def windows_outcomes() -> set[str]:
    text = (WINDOWS / "Outcome.cs").read_text(encoding="utf-8")
    members = re.search(r"enum Outcome\s*\{([^}]*)\}", text)
    assert members, "Outcome.cs declares the enum Outcome"
    return {snake(one.strip()) for one in members.group(1).split(",") if one.strip()} - not_recorded()


def windows_exit_codes() -> dict[str, int]:
    text = (WINDOWS / "Outcome.cs").read_text(encoding="utf-8")
    later = re.search(r"const int TryLater = (\d+);", text)
    switch = re.search(r"int ExitCode\(\)(.*?)default: return (\d+);", text, re.DOTALL)
    members = re.search(r"enum Outcome\s*\{([^}]*)\}", text)
    assert later and switch and members, "Outcome.cs turns each outcome into an exit code"
    codes = {snake(one.strip()): int(switch.group(2)) for one in members.group(1).split(",") if one.strip()}
    for cases, code in re.findall(r"((?:case Outcome\.\w+:\s*)+)return (\w+);", switch.group(1)):
        for one in re.findall(r"Outcome\.(\w+)", cases):
            codes[snake(one)] = int(later.group(1) if code == "TryLater" else code)
    return codes


def shell_function(name: str) -> str:
    text = (MACOS / "install_record.sh").read_text(encoding="utf-8")
    found = re.search(rf"^{name}\(\) \{{\n(.*?)^\}}", text, re.MULTILINE | re.DOTALL)
    assert found, f"install_record.sh defines {name}"
    return found.group(1)


def macos_outcomes() -> set[str]:
    return set(re.findall(r"^\s+echo (\w+)$", shell_function("stopped_because"), re.MULTILINE)) | set(
        re.findall(r"outcome=(\w+)", shell_function("record_run"))
    )


def fields_written(text: str) -> list[str]:
    return re.findall(r'\\?"(\w+)\\?":', text)


def check_policy(windows_report: str) -> None:
    policy = (WINDOWS / "MachinePolicy.cs").read_text(encoding="utf-8")
    key = POLICY["windows"]["machine"].split("\\", 1)[1].replace("{productName}", '" + Facts.ProductName + @"')
    check(f'Key => @"{key}";' in policy, "the Windows installer reads the policy's key")
    check(POLICY["windows"]["person"].endswith(POLICY["windows"]["machine"].split("\\", 1)[1]), "for the person too")
    check("RegistryHive.LocalMachine, RegistryHive.CurrentUser" in policy, "the machine first, then the person")
    telemetry = POLICY["settings"]["Telemetry"]
    values = ", ".join(f'"{one}"' for one in telemetry["values"])
    check(f"TelemetryValues = {{ {values} }};" in policy, "with the values of Telemetry")
    check(f'TelemetryDefault = "{telemetry["default"]}";' in policy, "and its default")
    check("MachinePolicy.Telemetry" in windows_report, "and reports only as Telemetry allows")
    shell = shell_function("it_telemetry")
    machine = POLICY["macos"]["machine"].replace("/Library/Managed Preferences", "$managed_preferences")
    person = POLICY["macos"]["person"].replace("/Library/Managed Preferences", "$managed_preferences")
    as_shell = {"{packageId}.plist": "$package_id", "{user}": "$person"}
    for said, written in as_shell.items():
        machine, person = machine.replace(said, written), person.replace(said, written)
    check(f'"{machine}"' in shell and f'"{person}"' in shell, "the macOS installer reads the managed preferences")
    check(shell.index(f'"{machine}"') < shell.index(f'"{person}"'), "of the machine first, then of the person")
    check(f'case "$said" in {" | ".join(telemetry["values"])})' in shell, "with the values of Telemetry")
    check(f"    echo {telemetry['default']}\n" in shell, "and its default")
    managed = re.search(r'^managed_preferences="\$root(.*)"$', (MACOS / "install_record.sh").read_text(), re.MULTILINE)
    check(managed is not None and POLICY["macos"]["machine"].startswith(managed.group(1) + "/"), "under the root")


def main() -> None:
    outcomes = set(CONTRACT["outcomes"])
    windows, macos = windows_outcomes(), macos_outcomes()
    check(windows <= outcomes, f"every outcome the Windows installer records is in the contract: {windows - outcomes}")
    check(macos <= outcomes, f"every outcome the macOS installer records is in the contract: {macos - outcomes}")
    check(
        windows | macos == outcomes,
        f"every outcome in the contract is recorded somewhere: {outcomes - windows - macos}",
    )

    check(windows_exit_codes() == CONTRACT["windowsExitCodes"], "the Windows installer ends with the contract's codes")

    log = CONTRACT["windowsLog"].removeprefix("%TEMP%\\")
    log_source = (WINDOWS / "Log.cs").read_text(encoding="utf-8")
    check(f'"{log}"' in log_source and "Path.GetTempPath()" in log_source, "and logs where the contract says")

    fields, reported = list(CONTRACT["fields"]), list(CONTRACT["report"]["fields"])
    windows_record = (WINDOWS / "InstallRecord.cs").read_text(encoding="utf-8")
    windows_report = (WINDOWS / "InstallReport.cs").read_text(encoding="utf-8")
    macos_record = (MACOS / "install_record.sh").read_text(encoding="utf-8")
    check(fields_written(windows_record) == fields, "the Windows record has the contract's fields, in its order")
    check(fields_written(shell_function("write_install_record")) == fields, "and so has the macOS record")
    check(fields_written(windows_report) == reported, "the Windows report has the contract's fields, in its order")
    check(fields_written(shell_function("send_install_report")) == reported, "and so has the macOS report")
    route = CONTRACT["report"]["route"].removeprefix("POST {workspace}")
    check(f'Route = "{route}"' in windows_report, "the Windows installer reports where the contract says")
    check(f"report_route={route}\n" in macos_record, "and so does macOS")
    sourcing = [one for one in MACOS.iterdir() if one.is_file() and '. "$here/install_record.sh"' in one.read_text()]
    parts = set(re.findall(r'\\"part\\":\\"(\w+)', windows_report)) | {one.stem for one in sourcing}
    check(parts == set(CONTRACT["report"]["parts"]), f"the parts that report are the contract's: {parts}")
    check_policy(windows_report)

    folder, name = Path(CONTRACT["windows"].replace("\\", "/")).parts[-2:]
    check(f'"{folder}", "{name}"' in windows_record, "the Windows record is where the contract says")
    state = re.search(r'^state="\$root(.*)"$', (MACOS / "archicad.sh").read_text(encoding="utf-8"), re.MULTILINE)
    check(state is not None and f"{state.group(1)}/{name}" == CONTRACT["macos"], "the macOS record is where it says")
    check('record_path="$state/' + name + '"' in macos_record, "and the macOS installer writes it there")
    print("install record: passed")


if __name__ == "__main__":
    main()
