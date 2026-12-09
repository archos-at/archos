import logging

import pytest

from agent.common.callbacks import VerboseTraceCallback


class TestVerboseTraceCallback:
    def test_for_new_run_returns_fresh_instance_with_same_config(self):
        callback = VerboseTraceCallback(log_reasoning=False, max_chars=1000)
        callback.current_input = "old input"
        callback.active_chains = {"run-1": "chain"}
        callback.depth = 3

        fresh = callback.for_new_run()

        assert fresh is not callback
        assert isinstance(fresh, VerboseTraceCallback)
        assert fresh.log_reasoning is False
        assert fresh.max_chars == 1000
        assert fresh.current_input is None
        assert fresh.active_chains == {}
        assert fresh.depth == 0

    def test_a_refused_argument_is_a_warning_naming_the_tool(self, caplog):
        from pydantic import BaseModel
        from pydantic import ValidationError

        class InputArgsSchema(BaseModel):
            page: int = 1

        with pytest.raises(ValidationError) as refused:
            InputArgsSchema.model_validate({"page": ""})
        callback = VerboseTraceCallback()
        callback.on_tool_start(serialized={"name": "ris_search"}, input_str="{}", run_id="r1")
        with caplog.at_level(logging.WARNING, logger="agent.common.callbacks"):
            callback.on_tool_error(error=refused.value, run_id="r1")
        (record,) = caplog.records
        assert record.levelno == logging.WARNING
        assert "ris_search" in record.getMessage()

    def test_a_tool_that_raised_is_still_an_error(self, caplog):
        callback = VerboseTraceCallback()
        callback.on_tool_start(serialized={"name": "ris_search"}, input_str="{}", run_id="r2")
        with caplog.at_level(logging.WARNING, logger="agent.common.callbacks"):
            callback.on_tool_error(error=RuntimeError("RIS unreachable"), run_id="r2")
        (record,) = caplog.records
        assert record.levelno == logging.ERROR
        assert "ris_search" in record.getMessage()
