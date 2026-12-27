from pathlib import Path
from tempfile import TemporaryDirectory

import pytest

from agent.common.prompt_utils import PromptError
from agent.common.prompt_utils import load_prompt
from agent.common.prompt_utils import render_prompt_template


class TestLoadPrompt:
    def test_load_prompt_file_not_found(self):
        with TemporaryDirectory() as tmpdir:
            prompt_path = Path(tmpdir)

            with pytest.raises(PromptError) as exc_info:
                load_prompt(prompt_path, "nonexistent")

            assert "Prompt file not found" in str(exc_info.value)
            assert "nonexistent" in str(exc_info.value)


class TestRenderPromptTemplate:
    def test_render_undefined_variable_error(self):
        template = "Hello, {{ undefined_var }}!"

        with pytest.raises(PromptError) as exc_info:
            render_prompt_template(template)

        assert "Failed to render template" in str(exc_info.value)
