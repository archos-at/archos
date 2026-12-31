from __future__ import annotations

import importlib.metadata
import tomllib
from pathlib import Path

import meteorjson
import orjson
import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_an_orjson_import_loads_meteorjson():
    assert orjson is meteorjson


def test_upstream_orjson_is_not_installed():
    with pytest.raises(importlib.metadata.PackageNotFoundError):
        importlib.metadata.distribution("orjson")


def test_the_lockfile_does_not_bring_upstream_orjson_back():
    lock = tomllib.loads((ROOT / "uv.lock").read_text(encoding="utf-8"))

    assert "orjson" not in {package["name"] for package in lock["package"]}
