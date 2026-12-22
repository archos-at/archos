from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ci"))

import test_shard  # noqa: E402 - a script in ci/, loaded by path

ROOTS = ["tests/", "packages/agent/tests/", "evals/"]


def test_every_test_file_is_in_exactly_one_shard() -> None:
    files = test_shard.test_files(ROOTS, set())
    split = test_shard.shards(test_shard.weights(files, {}), 4)

    assert "tests/test_test_shard.py" in files
    assert sorted(file for shard in split for file in shard) == files


def test_an_ignored_file_is_in_no_shard() -> None:
    assert "tests/test_test_shard.py" not in test_shard.test_files(ROOTS, {"tests/test_test_shard.py"})


def test_the_shards_weigh_about_the_same() -> None:
    weight = test_shard.weights(["a", "b", "c", "d"], {"a::x": 6.0, "a::y": 3.0, "b::x": 5.0, "c::x": 4.0})

    assert weight["d"] == weight["a"] - 3.0
    assert test_shard.shards(weight, 2) == [["a", "c"], ["b", "d"]]
