from types import SimpleNamespace

from agent.common.tool_validation import validate_tool_availability


def _tool(name: str, description: str) -> SimpleNamespace:
    return SimpleNamespace(name=name, description=description)


def test_a_registered_stub_is_unavailable_with_its_reason():
    stub = _tool("web_search", "Web search tool (unavailable - missing TAVILY_API_KEY).")
    assert validate_tool_availability([stub], enable_logging=False) == (
        False,
        0,
        ["web_search (missing TAVILY_API_KEY)"],
    )


def test_a_real_tool_that_mentions_missing_data_is_available():
    tools = [
        _tool("ifc_query", "Checks the model: duplicated GlobalIds, missing standard property sets."),
        _tool("ifc_measure", "A declared one is repeated, a missing one is missing and is never derived."),
    ]
    assert validate_tool_availability(tools, enable_logging=False) == (True, 2, [])
