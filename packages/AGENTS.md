# Libraries: `packages/`

- `brand/`: edit `tokens.json`, `identity.json` or `css/`, never an app's copy, then `node packages/brand/sync.mjs`.
- `ifc-spatial-py` has its own `uv.lock`: run `task pkg:test`, not `uv run pytest`. Its `tests/test_parity.py` numbers are frozen; nothing regenerates them.
- A tool's `nat.plugins` entry point goes in its own package's `pyproject.toml`. Nothing reports a missing one.
- Read a third-party key from the tool's config at build time, never from `os.environ` at import.
- Text from outside reaches a model only through `render_grounding_block`, `quote()` or `named()`: anything else lets a document speak as the system.
- "No supporting passage" is `GroundingBlock.coverage_gap`; a passage is never withheld (ADR-0064).
