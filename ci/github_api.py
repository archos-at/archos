#!/usr/bin/env python3

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from collections.abc import Callable
from typing import Any

Get = Callable[[str], Any]

_SHA = re.compile(r"^[0-9a-f]{40}$")


def workflow_path(workflow_ref: str, repo: str) -> str:
    path = workflow_ref.split("@", 1)[0]
    prefix = f"{repo}/"
    if not path.startswith(prefix):
        raise ValueError(f"GITHUB_WORKFLOW_REF {workflow_ref!r} is not in {repo}")
    return path[len(prefix) :]


def github_get(api_url: str, token: str) -> Get:

    def get(path: str) -> Any:
        base = urllib.parse.urlsplit(api_url)
        if base.scheme != "https" or not base.netloc:
            raise ValueError(f"GITHUB_API_URL must be an https URL, got {api_url!r}")
        request = urllib.request.Request(
            api_url.rstrip("/") + path,
            headers={
                "Accept": "application/vnd.github+json",
                "Authorization": f"Bearer {token}",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        # nosemgrep: python.lang.security.audit.dynamic-urllib-use-detected.dynamic-urllib-use-detected
        with urllib.request.urlopen(request, timeout=20) as response:  # noqa: S310 - fixed https API base
            return json.load(response)

    return get
