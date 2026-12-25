import pytest

from cad_connector.archicad_port import ArchicadPort

PORT = ArchicadPort(19723, 28, server=None)
PREFIX = "Error executing tool archicad_call_tool: "


@pytest.mark.parametrize(
    ("text", "code", "said"),
    [
        ("Invalid arguments provided: elements", "invalid", "elements"),
        ("Port 19723 is not an active Archicad connection.", "unavailable", "Archicad closed"),
        ("error: {code=None, message='HTTP error: Server disconnected}'", "unavailable", "Archicad closed"),
        ("error: {code=4010, message='The add-on command is not registered.}'", "refused", "Archicad 28"),
        ("error: {code=-2130313114, message='The element's {odd} name}'", "archicad", "The element's {odd} name"),
        ("Something new", "archicad", "Something new"),
    ],
)
def test_the_server_s_words_become_an_error_code(text, code, said):
    failure = PORT._failure("elements_get_stories", PREFIX + text)
    assert failure.code == code
    assert said in failure.message
    assert "code=" not in failure.message
