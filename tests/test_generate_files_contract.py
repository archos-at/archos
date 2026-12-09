from pathlib import Path

import pytest

from scripts.generate_files_contract import control_characters
from scripts.generate_files_contract import without_control_characters


def test_a_generated_file_with_a_raw_control_character_is_named_and_refused(tmp_path: Path) -> None:
    escaped = tmp_path / "escaped.ts"
    escaped.write_text(
        "export const name = z.string().regex(/^[^\\x00-\\x1F\\x7F-\\x9F]*$/);\r\n\tnext\n", encoding="utf-8"
    )
    raw = tmp_path / "raw.ts"
    raw.write_text("first\nexport const name = z.string().regex(/^[^\x00-\x1f]*$/);\n", encoding="utf-8")

    assert control_characters([escaped]) == []
    assert [held.rsplit("/", 1)[-1] for held in control_characters([escaped, raw])] == ["raw.ts:2"]
    with pytest.raises(SystemExit, match="xHH escapes"):
        without_control_characters([raw])
