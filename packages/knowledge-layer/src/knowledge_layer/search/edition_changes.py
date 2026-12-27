from __future__ import annotations


def stored_change_classes() -> list[str]:
    from agent.knowledge.doc_class_vocabulary import CHANGE_DOC_CLASSES
    from agent.knowledge.doc_class_vocabulary import qdrant_doc_class

    return [qdrant_doc_class(name) for name in CHANGE_DOC_CLASSES]


def only_change_documents(file_names) -> bool:
    from agent.common.norm_registry import guess_doc_class
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    names = [name for name in file_names or () if name]
    return bool(names) and all(is_change_doc_class(guess_doc_class(name)) for name in names)


def reads_changes(*, doc_class: str | None = None, file_name: str | None = None) -> bool:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    return is_change_doc_class(doc_class) or only_change_documents([file_name])


def is_change_document(chunk) -> bool:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    return is_change_doc_class((getattr(chunk, "metadata", None) or {}).get("doc_class"))
