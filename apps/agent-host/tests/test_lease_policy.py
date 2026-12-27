from __future__ import annotations

import pytest

from agent_host.jobs import lease_policy


@pytest.mark.parametrize(
    ("raw", "floor", "expected"),
    [
        (None, None, 7),
        ("", None, 7),
        ("many", None, 7),
        ("-2", None, -2),
        ("0", 0, 0),
        ("-1", 0, 7),
        ("0", 1, 7),
        ("12", 1, 12),
    ],
)
def test_int_env_falls_back_below_its_floor_and_on_anything_not_a_number(monkeypatch, raw, floor, expected):
    if raw is None:
        monkeypatch.delenv("TEST_LEASE", raising=False)
    else:
        monkeypatch.setenv("TEST_LEASE", raw)

    assert lease_policy.int_env("TEST_LEASE", 7, floor=floor) == expected


def test_the_liveness_marker_is_written_and_a_failed_write_does_not_raise(tmp_path, caplog):
    marker = tmp_path / "alive"
    lease_policy.touch_liveness(str(marker))
    assert marker.read_text() == "ok"

    lease_policy.touch_liveness(str(tmp_path / "missing" / "alive"))
    assert "Could not write the liveness file" in caplog.text
