from __future__ import annotations

from collections.abc import Iterable


def guideline_families(text: str | None) -> frozenset[str]:
    from agent.common.family_query import listed_guideline_numbers

    return frozenset(number.split(".")[0] for number in listed_guideline_numbers(text or ""))


def _on_the_base_shelf(chunk) -> bool:
    from agent.common.source_kinds import Shelf

    return str((getattr(chunk, "metadata", None) or {}).get("shelf") or "") == str(Shelf.BASE)


def other_guidelines(chunks, query: str) -> tuple[list, frozenset[str]]:
    asked = guideline_families(query)
    if not asked:
        return list(chunks), frozenset()
    from .hit_metadata import hit_display_title
    from .hit_metadata import resolve_display_titles

    base = [chunk for chunk in chunks if _on_the_base_shelf(chunk)]
    titles = resolve_display_titles(base) if base else {}
    kept, left_out = [], set()
    for chunk in chunks:
        title = hit_display_title(chunk, titles) if _on_the_base_shelf(chunk) else None
        named = guideline_families(title)
        if named and not named & asked:
            left_out.add(title)
        else:
            kept.append(chunk)
    return kept, frozenset(left_out)


NAMED_TITLES = 4


def other_guidelines_notice(left_out: Iterable[str], query: str) -> str:
    titles = sorted(left_out)
    if not titles or not guideline_families(query):
        return ""
    named = ", ".join(f'"{title}"' for title in titles[:NAMED_TITLES])
    more = f" and {len(titles) - NAMED_TITLES} more" if len(titles) > NAMED_TITLES else ""
    return f"Left out passages of {named}{more}: each names a guideline the question does not.\n\n"


def names_an_asked_guideline(text: str, query: str) -> bool:
    asked = guideline_families(query)
    return not asked or bool(guideline_families(text) & asked)
