from pathlib import Path
from tempfile import TemporaryDirectory

import pytest

from agent.common.prompt_utils import PromptError
from agent.common.prompt_utils import load_prompt
from agent.common.prompt_utils import render_prompt_template
from agent.common.source_kinds import Shelf


class TestLoadPrompt:
    def test_load_prompt_exact_name(self):
        with TemporaryDirectory() as tmpdir:
            prompt_path = Path(tmpdir)
            (prompt_path / "system.j2").write_text("You are a helpful assistant.")

            result = load_prompt(prompt_path, "system.j2")
            assert result == "You are a helpful assistant."

    def test_load_prompt_without_extension(self):
        with TemporaryDirectory() as tmpdir:
            prompt_path = Path(tmpdir)
            (prompt_path / "researcher.j2").write_text("Research the topic: {{ topic }}")

            result = load_prompt(prompt_path, "researcher")
            assert result == "Research the topic: {{ topic }}"

    def test_load_prompt_exact_name_priority(self):
        with TemporaryDirectory() as tmpdir:
            prompt_path = Path(tmpdir)
            (prompt_path / "custom").write_text("Exact match content")
            (prompt_path / "custom.j2").write_text("With extension content")

            result = load_prompt(prompt_path, "custom")
            assert result == "Exact match content"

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

    def test_empty_docs_still_show_in_scope_empty_office_shelf(self, monkeypatch):
        from agent.knowledge import inventory as inventory_mod

        monkeypatch.setattr(inventory_mod, "in_scope_shelves_from_context", lambda: [Shelf.OFFICE_SHELF, Shelf.BASE])
        rendered = render_prompt_template("{{ document_inventory }}", available_documents=[])
        assert "### Bürobibliothek" in rendered
        assert "empty" in rendered.lower()
