import json

from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import SystemMessage

from agent.common.prompt_caching import CACHE_CONTROL_FIELD
from agent.common.prompt_caching import PROMPT_CACHE_KEY_FIELD
from agent.common.prompt_caching import SESSION_ID_FIELD
from agent.common.prompt_caching import begin_stable_prefix
from agent.common.prompt_caching import cached_system_message
from agent.common.prompt_caching import end_stable_prefix
from agent.common.prompt_caching import needs_cache_marker
from agent.common.prompt_caching import one_shot_calls
from agent.common.prompt_caching import prompt_cache_extra_body
from agent.common.prompt_caching import prompt_cache_key
from agent.common.prompt_caching import strip_block_breakpoints
from agent.common.prompt_caching import with_cache_marker
from agent.common.prompt_caching import with_prompt_cache_routing

TOOLS = [{"type": "function", "name": "knowledge_search", "parameters": {"type": "object"}}]


def _key(**overrides):
    args = {
        "system_prompt": "You are the office colleague.",
        "tools": TOOLS,
        "organization_id": "org_1",
        "model": "openai/gpt-5.6-luna",
    }
    args.update(overrides)
    return prompt_cache_key(**args)


def test_same_prefix_gives_the_same_key():
    assert _key() == _key()


def test_key_changes_with_the_system_prompt():
    assert _key() != _key(system_prompt="You are the agent. ")


def test_key_changes_with_the_tool_set():
    other = [{"type": "function", "name": "ifc_query", "parameters": {"type": "object"}}]
    assert _key() != _key(tools=other)


def test_key_changes_with_the_tenant_and_the_model():
    assert _key() != _key(organization_id="org_2")
    assert _key() != _key(model="anthropic/claude-sonnet-5")


def test_key_is_independent_of_dict_ordering():
    reordered = [{"name": "knowledge_search", "type": "function", "parameters": {"type": "object"}}]
    assert _key() == _key(tools=reordered)


def test_key_fits_openrouters_session_id_limit():
    assert len(_key()) <= 256


def test_parts_cannot_collide_across_the_separator():
    assert prompt_cache_key(system_prompt="ab", tools="c") != prompt_cache_key(system_prompt="a", tools="bc")


def test_routing_fields_preserve_an_existing_extra_body():
    merged = with_prompt_cache_routing({"plugins": [{"id": "response-healing"}]}, "session-abc")
    assert merged["plugins"] == [{"id": "response-healing"}]
    assert merged[SESSION_ID_FIELD] == "session-abc"
    assert merged[PROMPT_CACHE_KEY_FIELD] == "session-abc"


def test_routing_never_overwrites_an_explicit_key():
    merged = with_prompt_cache_routing({SESSION_ID_FIELD: "chosen-by-the-caller"}, "session-abc")
    assert merged[SESSION_ID_FIELD] == "chosen-by-the-caller"


def test_routing_does_not_mutate_the_input():
    original = {"plugins": []}
    with_prompt_cache_routing(original, "session-abc")
    assert original == {"plugins": []}


def test_no_leading_system_message_means_no_key():
    assert prompt_cache_extra_body([HumanMessage(content="hi")], {}) is None
    assert prompt_cache_extra_body([], {}) is None


def test_one_turns_iterations_share_a_key():
    system = SystemMessage(content="You are the office colleague.")
    kwargs = {"tools": TOOLS}
    first = prompt_cache_extra_body([system, HumanMessage(content="q")], kwargs, organization_id="org_1")
    grown = [system, HumanMessage(content="q"), AIMessage(content="thinking"), HumanMessage(content="tool result")]
    second = prompt_cache_extra_body(grown, kwargs, organization_id="org_1")
    assert first[SESSION_ID_FIELD] == second[SESSION_ID_FIELD]


def test_a_narrowed_tool_set_gets_its_own_key():
    system = SystemMessage(content="You are the office colleague.")
    messages = [system, HumanMessage(content="q")]
    full = prompt_cache_extra_body(messages, {"tools": TOOLS})
    narrowed = prompt_cache_extra_body(messages, {"tools": []})
    assert full[SESSION_ID_FIELD] != narrowed[SESSION_ID_FIELD]


def test_the_envelope_response_format_is_part_of_the_key():
    system = SystemMessage(content="You are the office colleague.")
    messages = [system, HumanMessage(content="q")]
    strict = prompt_cache_extra_body(messages, {"response_format": {"type": "json_schema"}})
    loose = prompt_cache_extra_body(messages, {"response_format": {"type": "json_object"}})
    assert strict[SESSION_ID_FIELD] != loose[SESSION_ID_FIELD]


class TestClaudeIsAskedToCache:
    def test_only_the_opt_in_families_need_the_marker(self):
        assert needs_cache_marker("anthropic/claude-opus-5.5")
        assert needs_cache_marker("~anthropic/claude-opus-latest")
        assert not needs_cache_marker("openai/gpt-6-luna")
        assert not needs_cache_marker(None)

    def test_a_claude_call_carries_the_marker_and_the_routing_key(self):
        messages = [SystemMessage(content="You are the office colleague."), HumanMessage(content="q")]
        body = prompt_cache_extra_body(messages, {}, model="anthropic/claude-opus-5.5")
        assert body[CACHE_CONTROL_FIELD] == {"type": "ephemeral"}
        assert body[SESSION_ID_FIELD].startswith("grid-")

    def test_a_claude_call_without_a_system_prompt_still_caches(self):
        body = prompt_cache_extra_body([HumanMessage(content="hi")], {}, model="anthropic/claude-opus-5.5")
        assert body == {CACHE_CONTROL_FIELD: {"type": "ephemeral"}}

    def test_an_explicit_cache_control_wins(self):
        mine = {CACHE_CONTROL_FIELD: {"type": "ephemeral", "ttl": "1h"}}
        assert with_cache_marker(mine, "anthropic/claude-opus-5.5") == mine

    def test_other_models_are_untouched(self):
        messages = [SystemMessage(content="You are the office colleague."), HumanMessage(content="q")]
        assert CACHE_CONTROL_FIELD not in prompt_cache_extra_body(messages, {}, model="openai/gpt-6-luna")


class TestAStablePrefixKeepsTheShard:
    STATIC = "You are the agent. [rules, tools, schema]"

    def _body(self, tail: str):
        messages = [SystemMessage(content=self.STATIC + tail), HumanMessage(content="q")]
        return prompt_cache_extra_body(messages, {"tools": TOOLS}, organization_id="org_1")

    def test_turns_that_share_the_prefix_share_the_key(self):
        token = begin_stable_prefix(self.STATIC)
        try:
            first = self._body("\n## Context\nCurrent date: 2026-09-15\nread: nothing")
            second = self._body("\n## Context\nCurrent date: 2026-09-16\nread: OIB-2 4.1")
        finally:
            end_stable_prefix(token)
        assert first[SESSION_ID_FIELD] == second[SESSION_ID_FIELD]

    def test_unnamed_the_whole_message_is_the_key(self):
        first = self._body("\nread: nothing")
        second = self._body("\nread: OIB-2 4.1")
        assert first[SESSION_ID_FIELD] != second[SESSION_ID_FIELD]

    def test_a_prompt_that_does_not_open_with_the_prefix_is_keyed_whole(self):
        token = begin_stable_prefix("Another agent's prefix")
        try:
            named = self._body("\nread: nothing")
        finally:
            end_stable_prefix(token)
        assert named[SESSION_ID_FIELD] == self._body("\nread: nothing")[SESSION_ID_FIELD]

    def test_the_named_prefix_is_the_key_itself(self):
        token = begin_stable_prefix(self.STATIC)
        try:
            named = self._body("\nanything")
        finally:
            end_stable_prefix(token)
        bare = prompt_cache_key(system_prompt=self.STATIC, organization_id="org_1", model=None)
        assert named[PROMPT_CACHE_KEY_FIELD] == bare


class TestTheStaticSystemPromptCarriesOneBreakpoint:
    MARKED = [cached_system_message("You are the office colleague."), HumanMessage(content="Frage")]

    def test_the_helper_puts_the_marker_at_the_end_of_the_one_text_block(self):
        assert self.MARKED[0].content == [
            {"type": "text", "text": "You are the office colleague.", CACHE_CONTROL_FIELD: {"type": "ephemeral"}}
        ]

    def test_kept_on_every_openrouter_route_whatever_the_family(self):
        assert strip_block_breakpoints(self.MARKED, openrouter=True) is self.MARKED

    def test_taken_off_a_route_that_is_not_openrouter(self):
        stripped = strip_block_breakpoints(self.MARKED, openrouter=False)
        assert stripped[0].content == "You are the office colleague."
        assert stripped[1] is self.MARKED[1]
        assert self.MARKED[0].content[0][CACHE_CONTROL_FIELD] == {"type": "ephemeral"}, "input mutated"

    def test_the_marker_does_not_re_key_a_shard(self):
        plain = [SystemMessage(content="You are the office colleague."), HumanMessage(content="Frage")]
        model = "openai/gpt-6.1-terra"
        marked_key = prompt_cache_extra_body(self.MARKED, {}, organization_id="org_1", model=model)
        plain_key = prompt_cache_extra_body(plain, {}, organization_id="org_1", model=model)
        assert marked_key[PROMPT_CACHE_KEY_FIELD] == plain_key[PROMPT_CACHE_KEY_FIELD]


class TestTheMarkerIsOnTheWire:
    def _payload(self, model: str, *, responses: bool = False) -> dict:
        from langchain_openai import ChatOpenAI

        from agent.common.llm_factory import prepare_request

        llm = ChatOpenAI(
            model=model, api_key="test", base_url="https://openrouter.ai/api/v1", use_responses_api=responses
        )
        kwargs: dict = {}
        messages = prepare_request(llm, TestTheStaticSystemPromptCarriesOneBreakpoint.MARKED, kwargs)
        return llm._get_request_payload(messages, **kwargs)

    def test_chat_completions_carries_the_block_marker_to_openrouter(self):
        system = self._payload("openai/gpt-6.1-terra")["messages"][0]
        assert system["content"][-1][CACHE_CONTROL_FIELD] == {"type": "ephemeral"}

    def test_every_family_gets_the_block_marker(self):
        for model in ("mistralai/mistral-large-4-0", "deepseek/deepseek-v4", "qwen/qwen-4-max", "x-ai/grok-5"):
            system = self._payload(model)["messages"][0]
            assert system["content"][-1][CACHE_CONTROL_FIELD] == {"type": "ephemeral"}, model

    def test_the_responses_api_drops_it_which_is_why_the_chat_role_left_it(self):
        system = self._payload("openai/gpt-6.1-terra", responses=True)["input"][0]
        assert all(CACHE_CONTROL_FIELD not in block for block in system["content"])


def test_the_chat_role_runs_on_chat_completions():
    from pathlib import Path

    import yaml

    root = Path(__file__).resolve().parents[4]
    config = yaml.safe_load((root / "configs" / "config_oib_openrouter.yml").read_text())
    assert config["llms"]["research_llm"].get("api_type", "chat_completion") == "chat_completion"


class TestAOneShotCallWritesNothing:
    MESSAGES = [SystemMessage(content="Judge the answer."), HumanMessage(content="the evidence of one answer")]

    def _payload(self, model: str) -> dict:
        from langchain_openai import ChatOpenAI

        from agent.common.llm_factory import prepare_request

        llm = ChatOpenAI(model=model, api_key="test", base_url="https://openrouter.ai/api/v1")
        kwargs: dict = {}
        with one_shot_calls():
            messages = prepare_request(llm, self.MESSAGES, kwargs)
        return llm._get_request_payload(messages, **kwargs)

    def test_the_openai_family_turns_its_automatic_caching_off(self):
        payload = self._payload("openai/gpt-6.1-terra")
        assert payload["extra_body"]["prompt_cache_options"] == {"mode": "explicit"}
        assert "cache_control" not in json.dumps(payload)

    def test_only_models_that_write_unasked_get_the_switch(self):
        from agent.common.prompt_caching import writes_automatically

        for model in ("openai/gpt-5.6", "openai/gpt-6-luna", "openai/gpt-6.1-terra", "~openai/gpt-7"):
            assert writes_automatically(model), model
        for model in ("openai/gpt-5.5", "openai/gpt-4o", "openai/o3", "anthropic/claude-haiku-5.5", None):
            assert not writes_automatically(model), model
        assert "prompt_cache_options" not in json.dumps(self._payload("openai/gpt-4o"))

    def test_claude_is_not_asked_to_cache(self):
        payload = self._payload("anthropic/claude-haiku-5.5")
        assert "cache_control" not in json.dumps(payload)
        assert "prompt_cache_options" not in json.dumps(payload)

    def test_outside_it_a_call_caches_as_before(self):
        body = prompt_cache_extra_body(self.MESSAGES, {}, model="anthropic/claude-haiku-5.5")
        assert body[CACHE_CONTROL_FIELD] == {"type": "ephemeral"}
        assert "prompt_cache_options" not in body


class TestAChatTurnIsKeyedByItsConversation:
    STATIC = "You are the office colleague. [rules]"

    def _body(self, messages, *, tools=TOOLS, session="conv-1", org="org_1", model="openai/gpt-6.1-terra"):
        token = begin_stable_prefix(self.STATIC, session=session)
        try:
            return prompt_cache_extra_body(messages, {"tools": tools}, organization_id=org, model=model)
        finally:
            end_stable_prefix(token)

    def _request(self, *tail):
        return [cached_system_message(self.STATIC), HumanMessage(content="Frage"), *tail]

    def test_the_session_is_the_conversation(self):
        body = self._body(self._request())
        assert body[SESSION_ID_FIELD] == "conv-1"

    def test_the_key_is_the_org_the_model_and_the_static_prompt(self):
        first = self._body(self._request())
        later_round = self._body(self._request(AIMessage(content="gesucht"), HumanMessage(content="Ergebnis")))
        other_conversation = self._body(self._request(), session="conv-2")
        fewer_tools = self._body(self._request(), tools=[])
        assert first[PROMPT_CACHE_KEY_FIELD] == later_round[PROMPT_CACHE_KEY_FIELD]
        assert first[PROMPT_CACHE_KEY_FIELD] == other_conversation[PROMPT_CACHE_KEY_FIELD]
        assert first[PROMPT_CACHE_KEY_FIELD] == fewer_tools[PROMPT_CACHE_KEY_FIELD]
        assert first[PROMPT_CACHE_KEY_FIELD] != self._body(self._request(), org="org_2")[PROMPT_CACHE_KEY_FIELD]
        assert (
            first[PROMPT_CACHE_KEY_FIELD]
            != self._body(self._request(), model="anthropic/claude-opus-5.5")[PROMPT_CACHE_KEY_FIELD]
        )

    def test_the_session_holds_for_every_round_of_the_conversation(self):
        sessions = {
            self._body(self._request(*tail))[SESSION_ID_FIELD]
            for tail in ((), (AIMessage(content="a"), HumanMessage(content="b")), (HumanMessage(content="c"),))
        }
        assert sessions == {"conv-1"}

    def test_another_agents_call_inside_the_turn_keeps_its_own_key(self):
        judge = [SystemMessage(content="Judge the answer."), HumanMessage(content="evidence")]
        body = self._body(judge)
        assert body[SESSION_ID_FIELD] != "conv-1"
        assert body[SESSION_ID_FIELD] == body[PROMPT_CACHE_KEY_FIELD]


class TestTheLastMessageCarriesABreakpoint:
    STATIC = TestAChatTurnIsKeyedByItsConversation.STATIC

    def _payload(self, messages, model="openai/gpt-6.1-terra", *, scoped=True, openrouter=True):
        from langchain_openai import ChatOpenAI

        from agent.common.llm_factory import enforce_chat_request_contract
        from agent.common.llm_factory import prepare_request

        base = "https://openrouter.ai/api/v1" if openrouter else "https://api.example.com/v1"
        llm = enforce_chat_request_contract(ChatOpenAI(model=model, api_key="test", base_url=base))
        kwargs: dict = {}
        token = begin_stable_prefix(self.STATIC if scoped else None, session="conv-1")
        try:
            prepared = prepare_request(llm, messages, kwargs)
        finally:
            end_stable_prefix(token)
        return llm._get_request_payload(prepared, **kwargs)

    @staticmethod
    def _marked(message: dict) -> bool:
        content = message["content"]
        return isinstance(content, list) and CACHE_CONTROL_FIELD in content[-1]

    def test_the_question_carries_it(self):
        payload = self._payload([cached_system_message(self.STATIC), HumanMessage(content="Frage")])
        assert [self._marked(m) for m in payload["messages"]] == [True, True]
        assert payload["messages"][-1]["content"][-1]["text"] == "Frage"

    def test_a_round_ending_on_tool_results_carries_it_on_the_last_result(self):
        from langchain_core.messages import ToolMessage

        call = {"id": "c1", "name": "knowledge_search", "args": {"q": "x"}}
        call2 = {"id": "c2", "name": "knowledge_search", "args": {"q": "y"}}
        payload = self._payload(
            [
                cached_system_message(self.STATIC),
                HumanMessage(content="Frage"),
                AIMessage(content="", tool_calls=[call, call2]),
                ToolMessage(content="Treffer 1", tool_call_id="c1"),
                ToolMessage(content="Treffer 2", tool_call_id="c2"),
            ]
        )
        marks = [self._marked(m) for m in payload["messages"]]
        assert marks == [True, False, False, False, True]
        assert payload["messages"][-1]["content"][-1]["text"] == "Treffer 2"

    def test_it_moves_each_round(self):
        first = [cached_system_message(self.STATIC), HumanMessage(content="Frage")]
        grown = [*first, AIMessage(content="Zwischenstand"), HumanMessage(content="weiter")]
        payload = self._payload(grown)
        assert [self._marked(m) for m in payload["messages"]] == [True, False, False, True]

    def test_a_chat_request_never_exceeds_four_breakpoints_and_claude_gets_no_second_tail_marker(self):
        from agent.common.prompt_caching import cached_context_message

        payload = self._payload(
            [
                cached_system_message(self.STATIC),
                cached_context_message("<conversation_context>...</conversation_context>"),
                HumanMessage(content="Frage"),
            ],
            model="anthropic/claude-opus-5.5",
        )
        assert json.dumps(payload).count(CACHE_CONTROL_FIELD) == 3
        assert CACHE_CONTROL_FIELD not in payload.get("extra_body", {})

    def test_a_call_outside_the_chat_turn_is_left_as_it_was(self):
        payload = self._payload([SystemMessage(content="Judge."), HumanMessage(content="evidence")], scoped=False)
        assert [self._marked(m) for m in payload["messages"]] == [False, False]

    def test_a_route_that_is_not_openrouter_gets_no_marker_at_all(self):
        payload = self._payload([cached_system_message(self.STATIC), HumanMessage(content="Frage")], openrouter=False)
        assert "cache_control" not in json.dumps(payload)

    def test_a_one_shot_call_gets_no_tail_marker(self):
        with one_shot_calls():
            payload = self._payload([cached_system_message(self.STATIC), HumanMessage(content="Frage")])
        assert not self._marked(payload["messages"][-1])
