import pytest

from cad_connector.archicad_port import ArchicadPort, joined_entries
from cad_connector.official_server import ToolAnswer
from cad_connector.wire import CallFailed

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


KEPT = {"status": "completed", "resultHandle": "result:1", "summary": {"warning": "They may not line up."}}


class KeepingServer:
    """Answers a call with a handle, as the official server does for lists that do not match what was asked."""

    def __init__(self, reason: str) -> None:
        self.reason, self.asked = reason, []

    async def call_tool(self, name: str, arguments: dict) -> ToolAnswer:
        self.asked.append((name, arguments.get("continuation")))
        if name == "archicad_call_tool":
            return ToolAnswer({**KEPT, "deliveryReason": self.reason})
        if "continuation" not in arguments:
            entries = [{"path": ["note"], "textOffset": 0, "textLength": 4, "value": "ab"}]
            return ToolAnswer({"entries": entries, "truncated": True, "continuation": "0.1.x"})
        entries = [
            {"path": ["note"], "textOffset": 2, "textLength": 4, "value": "cd"},
            {"path": ["rows", 0], "value": ["W-01"]},
            {"path": ["rows", 1, 0], "value": "W-02"},
        ]
        return ToolAnswer({"entries": entries, "truncated": False})


async def _asked(server: KeepingServer) -> dict:
    async def running() -> KeepingServer:
        return server

    return await ArchicadPort(19723, 28, server=running).call("elements_get_element_table", {})


async def test_an_answer_the_server_keeps_back_is_read_as_it_is():
    server = KeepingServer("warning")
    assert await _asked(server) == {"note": "abcd", "rows": [["W-01"], ["W-02"]]}
    assert server.asked == [("archicad_call_tool", None), ("result_read", None), ("result_read", "0.1.x")]


async def test_an_answer_beyond_every_limit_asks_for_less():
    with pytest.raises(CallFailed, match="Ask for less") as failed:
        await _asked(KeepingServer("byte_limit"))
    assert failed.value.code == "invalid"


def test_an_answer_that_fits_one_entry_is_that_entry():
    assert joined_entries([{"path": [], "value": {"rows": []}}]) == {"rows": []}
