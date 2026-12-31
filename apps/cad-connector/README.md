# cad-connector

A headless program on an architect's machine, beside Archicad. It lets the
workspace's agent read, look at, rehearse and change the model that is open.

It starts the unmodified official MCP server (`tapir-archicad-mcp`, pinned in
`pyproject.toml`) as a child process and talks to it over stdio. To the workspace
it only makes outbound HTTPS requests. The wire is
[`contracts/cad-connector.json`](../../contracts/cad-connector.json), the pipe to
the Archicad add-on [`contracts/cad-addon-pipe.json`](../../contracts/cad-addon-pipe.json).

## Use it

```bash
uv sync
uv run cad-connector connect <code> --workspace https://…   # asks before it keeps the connection
uv run cad-connector run                                    # until Ctrl+C
uv run cad-connector status
uv run cad-connector disconnect
```

The add-on starts `cad-connector run --parent addon --workspace <url>` instead:
stdin and stdout are the pipe, and the end of stdin stops everything. Several
connectors on one machine agree on one that works; the others repeat its status.

The token is in the credential store of the machine, on macOS the Keychain. The
log, `connector.log`, holds no model content and lies in the data folder:
`%LOCALAPPDATA%` on Windows, `~/Library/Application Support` on macOS,
`~/.local/state/cad-connector` elsewhere, or `CAD_CONNECTOR_HOME`.

## Run the whole product without Archicad

`simulator/` answers Archicad's JSON API with a small apartment building. It
checks requests and its own answers against the schemas Tapir publishes for the
version pinned in `../archicad-addon/addon.json`. `task setup` fetches them once
into `~/.cache/tapir-schemas`, or by itself
`python3 ../archicad-addon/tools/fetch.py tapir-schemas`. The simulator checks
them against their SHA-256 in the pin, and does not start without them.

```bash
uv run cad-simulator run --archicad 30        # 25 to 30; --elements 20000, --without-tapir
task local:up                                 # from the repository root: the workspace
uv run cad-connector connect <code> --workspace http://localhost:3000
uv run cad-connector run --workspace http://localhost:3000
```

Then play the person at the machine:

```bash
uv run cad-simulator turn select T-21         # an Element ID or a GUID
uv run cad-simulator turn edit T-21 2.4       # a new height: a preview made before is drift now
uv run cad-simulator turn dialog on           # Archicad stops answering; `off` lets it go on
uv run cad-simulator turn interrupt quit ExecuteCommands after
uv run cad-simulator turn undo                # also: draw, hide <id>, open <name>, window <type>, tapir none, quit
uv run cad-simulator turn state
```

A Linux machine without a secret service has no credential store. For
development only, use the file store of the tests:

```bash
export PYTHONPATH=tests PYTHON_KEYRING_BACKEND=file_keyring.FileKeyring TEST_KEYRING_FILE=/tmp/keyring.json
```

## Test it

```bash
uv run pytest
uv run ruff check . && uv run ruff format --check .
uv run python benchmarks/overhead.py          # 20,000 elements, about half a minute
```

The end-to-end tests run a workspace, the connector, the official server and the
simulator. The connector works in every Archicad it finds on this computer, so a
run moves into a network of its own on Linux, and elsewhere refuses to start while
an Archicad or a simulator is open.

## Raise the official server's version

`command_policy.json` says for every command of the server whether it is `read`,
`change` or `refused`, and holds the hash of the schema that was reviewed. A
command that is not listed, or whose schema moved, does not run. `undo` says what
Archicad's own undo makes of a change: `restores` brings everything back, `fails`
stops it with an error, and none given means that something stays. Enter
`restores` only for a command you saw taken back whole.

1. Change the pin in `pyproject.toml` and `server` in `command_policy.json`; `uv lock`.
2. For a new Tapir, raise `tapir` in `../archicad-addon/addon.json`: its version and
   the SHA-256 of its add-ons and of its schema files, which
   `python3 ../archicad-addon/tools/fetch.py tapir-schemas` names when they differ.
3. `uv run pytest tests/test_command_policy.py` names each new, removed and changed
   command. Review it, then enter its access and the hash the test prints.
4. The installers keep a Tapir that is already there, so keep the pins of the last one
   in `olderSchemaSha256`. `before_tapir` in `command_policy.json` says what a command
   was before a version of Tapir: `missing`, its first Archicad (`since`), the fields it
   `lacks` and those it `needs`. `tests/test_command_policy.py` compares it with the
   older schemas, and `tests/test_older_tapir_end_to_end.py` runs against them.

Nothing that writes the model, a file, the undo history, the person's view or
Teamwork may be `read`, and nothing that takes a path or a script: a read runs
without the person. A `change` that reaches a file, a library, a publisher set or
stored data names that parameter in `touches`, so that the card shows it whatever
the agent says of it. `presets` are always sent, such as that a file which
is there stays, unless the step names the preset itself; the card then says that the file is
replaced. A field or a choice in `withheld` is never taken, and `described` replaces what the
server says of a field. Where Tapir
lacks a read in an older Archicad, `stand_in` names the command the connector
answers it with there (`ANSWERED_HERE` in `command_reads.py`); called by itself,
the stand-in keeps its own access.

## Package it

```bash
uv run --locked --no-default-groups --group package pyinstaller --noconfirm packaging/cad-connector.spec
CAD_CONNECTOR_BUILD=dist/cad-connector uv run pytest tests/test_frozen_end_to_end.py
```

The result is the folder `dist/cad-connector`. PyInstaller builds only for the
system and processor it runs on, so the Windows folder needs a Windows machine,
and macOS one machine with Apple silicon and one with Intel.
