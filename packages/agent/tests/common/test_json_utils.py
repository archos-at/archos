from agent.common.json_utils import extract_json


class TestExtractJson:
    def test_extract_json_from_markdown_code_block(self):
        text = """Here is some JSON:
```json
{"intent": "research", "confidence": 0.95}
```
That was the JSON."""
        result = extract_json(text)
        assert result == {"intent": "research", "confidence": 0.95}

    def test_extract_json_embedded_in_text(self):
        text = 'The result is {"status": "success", "data": [1, 2, 3]} as expected.'
        result = extract_json(text)
        assert result == {"status": "success", "data": [1, 2, 3]}

    def test_extract_json_invalid_json(self):
        result = extract_json('{"key": "missing closing brace"')
        assert result is None

    def test_extract_json_from_malformed_markdown(self):
        text = """```json
{"key": "value"}"""
        result = extract_json(text)
        assert result == {"key": "value"}

    def test_extract_json_multiple_objects_returns_first(self):
        text = 'First: {"a": 1} Second: {"b": 2}'
        result = extract_json(text)
        assert result == {"a": 1}
