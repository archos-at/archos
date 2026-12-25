from __future__ import annotations

from pathlib import Path

import ratchet


def too_many(key: str, count: int, allowed: int) -> str:
    return f"{key} {count}>{allowed}"


def test_a_new_finding_fails_and_a_baselined_one_holds():
    assert ratchet.compare({"a.py": 1}, {}, too_many) == (["a.py 1>0"], [])
    assert ratchet.compare({"a.py": 1}, {"a.py": 1}, too_many) == ([], [])
    assert ratchet.compare({"a.py": 2}, {"a.py": 1}, too_many) == (["a.py 2>1"], [])


def test_the_baseline_only_moves_down():
    assert ratchet.compare({}, {"a.py": 1}, too_many) == ([], ["a.py"])
    assert ratchet.tightened({"a.py": 1, "c.py": 9}, {"a.py": 3, "b.py": 2}) == {"a.py": 1}


def test_what_is_under_the_floor_is_free_and_leaves_the_baseline():
    assert ratchet.compare({"a.py": 3}, {}, too_many, floor=3) == ([], [])
    assert ratchet.compare({"a.py": 4}, {}, too_many, floor=3) == (["a.py 4>3"], [])
    assert ratchet.compare({"a.py": 2}, {"a.py": 5}, too_many, floor=3) == ([], ["a.py"])
    assert ratchet.tightened({"a.py": 2, "b.py": 4}, {"a.py": 5, "b.py": 5}, floor=3) == {"b.py": 4}


def test_a_baseline_is_written_sorted_and_read_back(tmp_path: Path):
    ratchet.write(tmp_path / "baseline.json", {"b.py": 2, "ä.py": 1, "a.py": 1})

    assert list(ratchet.load(tmp_path / "baseline.json")) == ["a.py", "b.py", "ä.py"]
    assert "ä.py" in (tmp_path / "baseline.json").read_text(encoding="utf-8")
    assert ratchet.load(tmp_path / "absent.json") == {}
