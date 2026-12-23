import asyncio

import pytest

from cad_connector.archicad_port import ArchicadPort, holding_what_others_need, standing_back_until
from cad_connector.official_server import ToolAnswer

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


async def _in_the_background(port: ArchicadPort, nobody_asks: asyncio.Event) -> None:
    with standing_back_until(nobody_asks):
        await port.call("elements_get_stories")


def test_work_nobody_waits_for_lets_the_questions_of_a_person_go_first():
    async def told() -> list[str]:
        said = []

        async def answer(command, params, page_token, seconds):
            said.append(command)
            return ToolAnswer({}, ())

        port, nobody_asks = ArchicadPort(19723, 28, server=None), asyncio.Event()
        port._send_once = answer
        waiting = asyncio.create_task(_in_the_background(port, nobody_asks))
        await asyncio.sleep(0)
        await port.call("elements_highlight_elements")
        nobody_asks.set()
        await waiting
        return said

    assert asyncio.run(told()) == ["elements_highlight_elements", "elements_get_stories"]


def test_what_others_wait_for_is_finished_even_in_the_background():
    async def finishes() -> dict:
        async def answer(command, params, page_token, seconds):
            return ToolAnswer({"done": True}, ())

        port = ArchicadPort(19723, 28, server=None)
        port._send_once = answer
        with standing_back_until(asyncio.Event()), holding_what_others_need():
            return await asyncio.wait_for(port.call("elements_get_stories"), 5)

    assert asyncio.run(finishes()) == {"done": True}
