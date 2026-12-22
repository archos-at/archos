from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ci"))

import github_api  # noqa: E402


@pytest.mark.parametrize("api_url", ["http://api.github.com", "file:///etc", "ftp://api.github.com", "api.github.com"])
def test_a_non_https_api_url_is_refused_before_any_request(monkeypatch, api_url):
    def urlopen(*args, **kwargs):
        raise AssertionError("no request may be made")

    monkeypatch.setattr(github_api.urllib.request, "urlopen", urlopen)

    with pytest.raises(ValueError, match="https"):
        github_api.github_get(api_url, "token")("/repos/acme/grid")


def test_a_workflow_of_another_repository_is_refused():
    with pytest.raises(ValueError, match="is not in acme/grid"):
        github_api.workflow_path("mallory/grid/.github/workflows/ci.yml@refs/heads/develop", "acme/grid")
