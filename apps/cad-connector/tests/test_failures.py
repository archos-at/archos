from cad_connector.failures import Failures


def failing_at(line: int) -> Exception:
    namespace: dict = {}
    source = "\n" * (line - 1) + "def fail():\n    raise KeyError('Lindengasse 12')"
    exec(compile(source, "element_reads.py", "exec"), namespace)
    try:
        namespace["fail"]()
    except KeyError as error:
        return error


def test_a_failure_is_its_kind_and_place_counted_and_never_its_text(tmp_path):
    failures = Failures(tmp_path / "failures.json")
    for _ in range(3):
        failures.note(failing_at(10), "elements", "29")
    (one,) = failures.waiting()
    assert (one.kind, one.during, one.archicad_version, one.count) == ("KeyError", "elements", "29", 3)
    assert one.place.startswith("element_reads.py:11 < ")
    assert "Lindengasse" not in (tmp_path / "failures.json").read_text(encoding="utf-8")


def test_what_failed_outlasts_a_crash(tmp_path):
    Failures(tmp_path / "failures.json").note(failing_at(10), "sharing")
    (one,) = Failures(tmp_path / "failures.json").waiting()
    assert (one.kind, one.during, one.count) == ("KeyError", "sharing", 1)
