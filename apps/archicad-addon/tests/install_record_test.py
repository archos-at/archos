import json
import re
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent
CONTRACT = json.loads((FOLDER.parent.parent / "contracts" / "cad-install-outcome.json").read_text(encoding="utf-8"))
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


def macos_outcomes() -> set[str]:
    text = (MACOS / "install_record.sh").read_text(encoding="utf-8")
    return set(re.findall(r"^\s+echo (\w+)$", text, re.MULTILINE)) | set(
        re.findall(r"write_install_record install (\w+)", text)
    )


def fields_written(text: str) -> list[str]:
    return re.findall(r'\\?"(\w+)\\?":', text)


def main() -> None:
    outcomes = set(CONTRACT["outcomes"])
    windows, macos = windows_outcomes(), macos_outcomes()
    check(windows <= outcomes, f"every outcome the Windows installer records is in the contract: {windows - outcomes}")
    check(macos <= outcomes, f"every outcome the macOS installer records is in the contract: {macos - outcomes}")
    check(
        windows | macos == outcomes,
        f"every outcome in the contract is recorded somewhere: {outcomes - windows - macos}",
    )

    fields = list(CONTRACT["fields"])
    windows_record = (WINDOWS / "InstallRecord.cs").read_text(encoding="utf-8")
    macos_record = (MACOS / "install_record.sh").read_text(encoding="utf-8")
    check(fields_written(windows_record) == fields, "the Windows record has the contract's fields, in its order")
    check(fields_written(macos_record) == fields, "the macOS record has the contract's fields, in its order")

    folder, name = Path(CONTRACT["windows"].replace("\\", "/")).parts[-2:]
    check(f'"{folder}", "{name}"' in windows_record, "the Windows record is where the contract says")
    state = re.search(r'^state="\$root(.*)"$', (MACOS / "archicad.sh").read_text(encoding="utf-8"), re.MULTILINE)
    check(state is not None and f"{state.group(1)}/{name}" == CONTRACT["macos"], "the macOS record is where it says")
    check('record_path="$state/' + name + '"' in macos_record, "and the macOS installer writes it there")
    print("install record: passed")


if __name__ == "__main__":
    main()
