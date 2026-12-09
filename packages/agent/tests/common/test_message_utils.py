class TestResponseText:
    BLOCKS = [
        {"type": "reasoning", "summary": []},
        {"type": "text", "text": '{"items": ['},
        {"type": "text", "text": '"a"]}'},
    ]

    def test_a_block_list_yields_the_text_blocks_joined(self):
        from langchain_core.messages import AIMessage

        from agent.common.message_utils import response_text

        assert response_text(AIMessage(content=self.BLOCKS)) == '{"items": ["a"]}'
