from pathlib import Path

import agent


def _checkout(package_file: str) -> Path | None:
    return next((folder for folder in Path(package_file).resolve().parents if (folder / "uv.lock").is_file()), None)


if _checkout(agent.__file__) != _checkout(__file__):
    raise ImportError(
        f"agent is imported from {_checkout(agent.__file__)} and knowledge_layer from {_checkout(__file__)}, so a run "
        "would mix two checkouts. Give this checkout its own venv: UV_LINK_MODE=copy uv sync --group dev"
    )
