import logging
from typing import Any

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.outputs import LLMResult

from agent.common.tool_errors import is_argument_rejection

logger = logging.getLogger(__name__)


YELLOW = "\033[33m"
CYAN = "\033[36m"
GREEN = "\033[32m"
MAGENTA = "\033[35m"
RED = "\033[31m"
RESET = "\033[39m"
BOLD = "\033[1m"
DIM = "\033[2m"
RESET_ALL = "\033[0m"


class VerboseTraceCallback(BaseCallbackHandler):
    def __init__(self, log_reasoning: bool = True, max_chars: int = 5000):
        self.log_reasoning = log_reasoning
        self.max_chars = max_chars
        self.current_input: str | None = None
        self.active_chains: dict[Any, str] = {}
        self.active_tools: dict[Any, str] = {}
        self.depth = 0

    def _get_indent(self) -> str:
        return "  " * self.depth

    def on_chain_start(self, serialized: dict | None, inputs: dict, **kwargs) -> None:
        run_id = kwargs.get("run_id")

        if serialized:
            chain_name = serialized.get("name") or (
                serialized.get("id", ["unknown"])[-1] if serialized.get("id") else "chain"
            )
        else:
            chain_name = kwargs.get("name", "chain")

        if run_id:
            self.active_chains[run_id] = chain_name
            self.depth += 1

        if inputs and "messages" in inputs:
            messages = inputs["messages"]
            if messages and hasattr(messages[-1], "content"):
                self.current_input = messages[-1].content

        if "subagent" in chain_name.lower() or "agent" in chain_name.lower():
            logger.info("%s%s[Chain Start] %s%s", self._get_indent(), CYAN, chain_name, RESET)

    def on_chain_end(self, outputs: dict, **kwargs) -> None:
        run_id = kwargs.get("run_id")
        if run_id and run_id in self.active_chains:
            chain_name = self.active_chains.pop(run_id)
            if "subagent" in chain_name.lower() or "agent" in chain_name.lower():
                logger.info("%s%s[Chain End] %s%s", self._get_indent(), CYAN, chain_name, RESET)
            self.depth = max(0, self.depth - 1)

    def on_llm_start(self, serialized: dict | None, prompts: list[str], **kwargs) -> None:
        if serialized:
            model_name = serialized.get("name") or (
                serialized.get("id", ["LLM"])[-1] if serialized.get("id") else "LLM"
            )
        else:
            model_name = kwargs.get("name", "LLM")

        print(flush=True)
        logger.info("-" * 30)
        logger.info("%s[AGENT]%s %s", BOLD, RESET_ALL, model_name)
        if self.current_input:
            preview = self.current_input[:200] + "..." if len(self.current_input) > 200 else self.current_input
            logger.info("%sAgent input: %s%s", YELLOW, preview, RESET)

    def on_llm_end(self, response: LLMResult, **kwargs) -> None:
        if not response.generations:
            return

        generation = response.generations[0][0]
        message = generation.message if hasattr(generation, "message") else None

        if message:
            self._log_message_details(message)
        else:
            text = generation.text if hasattr(generation, "text") else str(generation)
            logger.info("%sAgent response: %s%s", CYAN, text[: self.max_chars], RESET)

        logger.info("-" * 30)
        print(flush=True)

    def _log_message_details(self, message: Any) -> None:
        reasoning_content = None
        if hasattr(message, "additional_kwargs"):
            reasoning_content = message.additional_kwargs.get("reasoning_content")

        if reasoning_content and self.log_reasoning:
            logger.info("%s[Reasoning]%s", MAGENTA, RESET_ALL)
            display = reasoning_content[: self.max_chars]
            if len(reasoning_content) > self.max_chars:
                display += f"... [truncated, {len(reasoning_content)} total chars]"
            logger.info("%s%s%s", DIM, display, RESET_ALL)

        content = getattr(message, "content", "")
        if content:
            logger.info("%s[Agent Response]%s", CYAN, RESET)
            display = content[: self.max_chars]
            if len(content) > self.max_chars:
                display += f"... [truncated, {len(content)} total chars]"
            logger.info("%s%s%s", CYAN, display, RESET)

        tool_calls = getattr(message, "tool_calls", None)
        if tool_calls:
            logger.info("%s[Tool Calls] %d tool(s) requested%s", GREEN, len(tool_calls), RESET)
            for tc in tool_calls:
                tool_name = tc.get("name", "unknown")
                tool_args = tc.get("args", {})
                args_preview = str(tool_args)[:300]
                logger.info("%s  → %s%s", GREEN, tool_name, RESET)
                logger.info("%s    Args: %s%s", DIM, args_preview, RESET_ALL)

        if hasattr(message, "response_metadata"):
            metadata = message.response_metadata
            token_usage = metadata.get("token_usage", {})
            model_name = metadata.get("model_name", "unknown")
            if token_usage:
                logger.info(
                    "%s[Tokens] prompt=%s, completion=%s, model=%s%s",
                    DIM,
                    token_usage.get("prompt_tokens", "N/A"),
                    token_usage.get("completion_tokens", "N/A"),
                    model_name,
                    RESET_ALL,
                )

    def on_tool_start(self, serialized: dict | None, input_str: str, **kwargs) -> None:
        tool_name = serialized.get("name", "unknown") if serialized else kwargs.get("name", "unknown")
        if kwargs.get("run_id") is not None:
            self.active_tools[kwargs["run_id"]] = tool_name
        logger.info("%s[Tool Start] %s%s", GREEN, tool_name, RESET)
        preview = input_str[:500] + "..." if len(input_str) > 500 else input_str
        logger.info("%s  Input: %s%s", DIM, preview, RESET_ALL)

    def on_tool_end(self, output: str, **kwargs) -> None:
        output_str = str(output)
        preview = output_str[:1000] + f"... [{len(output_str)} chars total]" if len(output_str) > 1000 else output_str
        logger.info("%s[Tool Result] %s%s", GREEN, preview, RESET)

    def on_tool_error(self, error: Exception, **kwargs) -> None:
        tool_name = self.active_tools.pop(kwargs.get("run_id"), None) or kwargs.get("name") or "unknown"
        level = logging.WARNING if is_argument_rejection(error) else logging.ERROR
        logger.log(level, "%s[Tool Error] %s: %s%s", RED, tool_name, error, RESET)
