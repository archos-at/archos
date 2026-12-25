from __future__ import annotations

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.sanitize import sanitize_report
from agent.citations.verification import verify_citations

CODE = """```python
rows = list(csv.reader(open(sys.argv[1])))
print(rows[0], rows[2], [1, 2], re.sub("[^1]", "", rows[3]))
```
"""
INLINE = "The first cell is `row[0]`, the last `row[2]`.\n"
XML = """```xml
<family>
  <parameter name="width" value="90"/>
</family>
```
"""


def _held(*names: str) -> SourceRegistry:
    registry = SourceRegistry()
    for name in names:
        registry.add(SourceEntry(citation_key=name, source_type="knowledge_layer", tool_name="knowledge_search"))
    return registry


def _settled(answer: str, registry: SourceRegistry, **options) -> str:
    verified = verify_citations(answer, registry, drop_unresolved=True, **options)
    return sanitize_report(verified.verified_report).sanitized_report


def test_an_answer_without_sources_keeps_the_indexes_in_its_code():
    answer = f"A script:\n\n{CODE}\n{INLINE}\nIt reads the file [1]."

    assert _settled(answer, _held()) == f"A script:\n\n{CODE}\n{INLINE}\nIt reads the file."


def test_an_index_in_code_is_no_citation_of_a_source_that_was_read():
    answer = f"{CODE}\n{INLINE}"
    registry = _held("Plan.pdf", "Notice.pdf")

    verified = verify_citations(answer, registry, reference_sources=registry.all_sources(), drop_unresolved=True)

    assert verified.verified_report == answer
    assert verified.removed_citations == [] and verified.valid_citations == []


def test_beside_cited_sources_only_the_citations_are_dropped_merged_and_renumbered():
    answer = (
        f"The stair is 1.20 m wide [2], the door 90 cm [3], nobody says why [1].\n\n{CODE}\n{INLINE}\n"
        "## Sources\n- [1] Unknown.pdf\n- [2] Plan.pdf\n- [3] Plan.pdf\n"
    )

    settled = _settled(answer, _held("Plan.pdf"))

    assert settled.startswith(
        f"The stair is 1.20 m wide [1], the door 90 cm [1], nobody says why.\n\n{CODE}\n{INLINE}\n"
    )
    assert settled.count("Plan.pdf") == 1 and "Unknown.pdf" not in settled


def test_a_clause_named_before_code_takes_no_index_out_of_it():
    registry = SourceRegistry()
    registry.add(SourceEntry(citation_key="Plan.pdf", chunk_text="Punkt 3.5 stairs", source_type="knowledge_layer"))
    answer = "Punkt 4.2 reads `rows[1]`, the stair is there [1].\n\n## Sources\n- [1] Plan.pdf\n"

    assert "`rows[1]`" in _settled(answer, registry, check_locus=True)


def test_xml_with_a_parameter_tag_is_shown_whole():
    answer = f"The family:\n\n{XML}\nThen load `<function name='x'>` again [1].\n\n## Sources\n- [1] Plan.pdf\n"

    settled = _settled(answer, _held("Plan.pdf"))

    assert settled.startswith(f"The family:\n\n{XML}\nThen load `<function name='x'>` again [1].\n\n## Sources\n")


def test_a_leaked_tool_call_is_cut_off_also_behind_code():
    answer = f'{XML}\nThe width is 90.\n<invoke name="search">\n<parameter name="query">stairs</parameter>'

    assert sanitize_report(answer).sanitized_report == f"{XML}\nThe width is 90.\n"


def test_two_stray_backticks_in_different_blocks_make_no_code_of_what_stands_between():
    answer = "Huber`s plan shows it [7].\n\n- The door [7]\n- Maier`s stair [7]\n"

    assert _settled(answer, _held()) == "Huber`s plan shows it.\n\n- The door\n- Maier`s stair\n"
