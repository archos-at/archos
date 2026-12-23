import pytest

from cad_connector.command_answers import answer_paths, answers_at
from cad_connector.command_policy import command_policy


def test_the_answers_of_all_commands_that_change_something_are_known_but_one():
    changing = [one for one in command_policy().commands.values() if one.access == "change"]
    assert [one.name for one in changing if answer_paths(one.title) is None] == ["project_set_project_info_field"]


@pytest.mark.parametrize(
    ("title", "path", "there"),
    [
        ("CreateLayout", "databases[0].databaseId", True),
        ("CreateLayout", "databases[7].databaseId.guid", True),
        ("CreateLayout", "databases", True),
        ("CreateLayout", "databases[0].database", False),
        ("CreateLayout", "databases.databaseId", False),
        ("CreateLayout", "layouts[0].layoutDatabaseId", False),
        ("API.CreateLayout", "createdNavigatorItemId.guid", True),
        ("ModifyDoors", "executionResults[0].success", False),
        ("SetProjectInfoField", "anything", True),
    ],
)
def test_a_path_is_checked_against_the_answer(title, path, there):
    assert answers_at(title, path) is there
