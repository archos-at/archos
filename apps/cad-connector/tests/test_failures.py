import json

from cad_connector.failures import KEPT, Failures
from cad_connector.wire import REPORT_FAILURES


def raised(error: Exception) -> Exception:
    try:
        raise error
    except Exception as caught:
        return caught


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


def test_what_happened_again_while_a_report_was_on_its_way_stays(tmp_path):
    failures = Failures(tmp_path / "failures.json")
    failures.note(failing_at(10), "elements")
    failures.note(failing_at(20), "elements")
    sent = failures.waiting()
    failures.note(failing_at(10), "elements")
    failures.sent(sent)
    (left,) = failures.waiting()
    assert (left.place.split(" < ")[0], left.count) == ("element_reads.py:11", 1)


def test_the_first_of_a_group_is_what_failed(tmp_path):
    failures = Failures(tmp_path / "failures.json")
    failures.note(raised(ExceptionGroup("tasks", [failing_at(30)])), "connection")
    assert [one.kind for one in failures.waiting()] == ["KeyError"]


def test_a_report_carries_a_bounded_number_and_the_file_too(tmp_path):
    failures = Failures(tmp_path / "failures.json")
    for line in range(1, KEPT + 20):
        failures.note(failing_at(line), "elements")
    assert len(failures.waiting()) == REPORT_FAILURES
    assert len(json.loads((tmp_path / "failures.json").read_text(encoding="utf-8"))) == KEPT


def test_an_unreadable_file_is_a_fresh_start(tmp_path):
    (tmp_path / "failures.json").write_text("{not json", encoding="utf-8")
    assert Failures(tmp_path / "failures.json").waiting() == []
