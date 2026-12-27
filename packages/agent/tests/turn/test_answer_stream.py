from agent.turn import answer_stream


def test_the_answer_streams_unless_the_platform_switch_is_off(monkeypatch):
    from agent.common import retrieval_settings

    settings: dict[str, int] = {}
    monkeypatch.setattr(retrieval_settings._settings, "resolve", lambda: settings)
    assert answer_stream.answer_streaming_enabled() is True
    settings["chat.answer_streaming"] = 0
    assert answer_stream.answer_streaming_enabled() is False
    settings["chat.answer_streaming"] = 1
    assert answer_stream.answer_streaming_enabled() is True


def test_a_responses_api_token_is_its_text_blocks_and_never_its_reasoning():
    from agent.turn.answer_stream import token_text

    blocks = [{"type": "reasoning", "summary": [{"text": "denke"}]}, {"type": "text", "text": "Hallo", "index": 0}]
    assert token_text(blocks) == "Hallo"
    assert token_text("Welt") == "Welt"
    assert token_text(None) == ""
