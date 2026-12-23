import pytest

from cad_connector.command_answers import answer_paths, answers_at
from cad_connector.command_policy import command_policy


def test_the_answers_of_all_commands_that_change_something_are_known_but_one():
    changing = [one for one in command_policy().commands.values() if one.access == "change"]
    unknown = [one.name for one in changing if answer_paths(one.title, one.official) is None]
    assert unknown == ["project_set_project_info_field"]


@pytest.mark.parametrize(
    ("title", "path", "there"),
    [
        ("CreateLayout", "databases[0].databaseId", True),
        ("CreateLayout", "databases[7].databaseId.guid", True),
        ("CreateLayout", "databases", True),
        ("CreateLayout", "databases[0].database", False),
        ("CreateLayout", "databases.databaseId", False),
        ("CreateLayout", "layouts[0].layoutDatabaseId", False),
        ("ModifyDoors", "executionResults[0].success", False),
        ("SetProjectInfoField", "anything", True),
    ],
)
def test_a_path_is_checked_against_the_answer(title, path, there):
    assert answers_at(title, path) is there


@pytest.mark.parametrize(
    ("name", "path"),
    [
        ("layout_create_layout", "createdNavigatorItemId.guid"),
        ("layout_create_layout_subset", "createdSubsetId.guid"),
        ("view_clone_project_map_item_to_view_map", "createdNavigatorItemId.guid"),
        ("view_create_view_map_folder", "createdFolderNavigatorItemId.guid"),
    ],
)
def test_archicad_s_own_command_answers_otherwise_than_the_add_on_s_of_the_same_name(name, path):
    command = command_policy().commands[name]
    assert answers_at(command.title, path, command.official)
    assert not answers_at(command.title, path)
