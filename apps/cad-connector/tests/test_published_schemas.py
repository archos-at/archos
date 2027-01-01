import sys

import pytest

from cad_simulator.commands import TAPIR
from cad_simulator.schema_check import COMMANDS, SCHEMA_FOLDER, TAPIR_VERSION, SchemasNotFetched, published
from contract import REPOSITORY

sys.path.insert(0, str(REPOSITORY / "apps" / "archicad-addon" / "tools"))
import fetch  # noqa: E402


def test_the_simulator_answers_only_commands_the_pinned_tapir_publishes():
    assert sorted(set(TAPIR) - set(COMMANDS)) == []


def test_the_simulator_reads_the_schemas_where_the_fetch_puts_them():
    assert fetch.tapir_schema_folder(TAPIR_VERSION) == SCHEMA_FOLDER / TAPIR_VERSION


def test_without_the_fetched_schemas_the_simulator_names_the_setup_step(tmp_path):
    with pytest.raises(SchemasNotFetched, match="task setup"):
        published(tmp_path, "command_definitions.js")


def test_a_schema_file_other_than_the_pinned_one_is_refused(tmp_path):
    (tmp_path / "command_definitions.js").write_text("var gCommands = [];", encoding="utf-8")
    with pytest.raises(SchemasNotFetched, match="task setup"):
        published(tmp_path, "command_definitions.js")
