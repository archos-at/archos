from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING
from typing import Any

from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line

from .models import PassageTarget

if TYPE_CHECKING:
    from knowledge_layer.browse import NewerRead


def _newer(document: Any, by_id: dict[str, Any], by_name: dict[str, Any]) -> Any | None:
    newer_id = getattr(document, "superseded_by_id", None)
    if newer_id:
        return by_id.get(str(newer_id))
    return by_name.get(str(getattr(document, "superseded_by", None) or ""))


def _current_revision(document: Any, documents: Sequence[Any]) -> str | None:
    by_id = {str(doc.document_id): doc for doc in documents if getattr(doc, "document_id", None)}
    by_name = {str(getattr(doc, "file_name", "")): doc for doc in documents}
    seen = {id(document)}
    current: str | None = None
    newer = _newer(document, by_id, by_name)
    while newer is not None and id(newer) not in seen:
        current = str(getattr(newer, "file_name", ""))
        seen.add(id(newer))
        newer = _newer(newer, by_id, by_name)
    return current


def _older_revision_notice(targets: Sequence[PassageTarget]) -> str:
    from agent.knowledge.restricted_use import may_name

    older = {(target.file_name, target.current) for target in targets if target.current and may_name(target.collection)}
    if not older:
        return ""
    return "".join(older_revision_line(name, current) for name, current in sorted(older))


def older_revision_line(name: str, current: str) -> str:
    return (
        f"Older version: {named(name, None)} is replaced by {named(current, None)} (confirmed), which is current. "
        "Say in the answer that you are reading the older version.\n\n"
    )


def unconfirmed_revision_line(name: str, newer: NewerRead | None) -> str:
    if newer is None:
        return ""
    if newer.doubts:
        return (
            f"Possibly an older version: {named(name, None)} may be an earlier state of "
            f"{named(newer.file_name, None)}. That is not certain (unclear: {', '.join(newer.doubts)}). "
            "Say so and ask which one counts.\n\n"
        )
    return (
        f"A newer version was read: {named(newer.file_name, None)} is a later state of {named(name, None)}. "
        "No person has confirmed it. Say in the answer that this one is probably not the current version.\n\n"
    )


def _unconfirmed_revision_notice(targets: Sequence[PassageTarget]) -> str:
    from agent.knowledge.restricted_use import may_name

    return "".join(
        sorted(
            {
                unconfirmed_revision_line(target.file_name, target.newer_read)
                for target in targets
                if not target.current and may_name(target.collection)
            }
        )
    )


def _newer_read(document: Any, documents: Sequence[Any]) -> NewerRead | None:
    from knowledge_layer.browse import NewerRead
    from knowledge_layer.revision_suggestions import derive_successors

    return next(
        (
            NewerRead(found.newer.file_name, found.doubts)
            for found in derive_successors(documents)
            if found.older is document
        ),
        None,
    )


def _mail_origin_notice(targets: Sequence[PassageTarget]) -> str:
    from agent.knowledge.mail_facts import mail_origin_label
    from agent.knowledge.restricted_use import may_name

    lines = {
        (target.file_name, label)
        for target in targets
        if may_name(target.collection) and (label := mail_origin_label(target.mail_origin))
    }
    return "".join(f"{named(name, None)} {one_line(label)}.\n\n" for name, label in sorted(lines))


def _target_notices(targets: Sequence[PassageTarget]) -> str:
    return _older_revision_notice(targets) + _unconfirmed_revision_notice(targets) + _mail_origin_notice(targets)
