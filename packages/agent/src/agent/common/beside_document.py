from __future__ import annotations

BESIDE_DOCUMENT_FIELD = "user_message.beside_document_id"
BESIDE_DOCUMENT_ABOUT = (
    "The document open beside the chat when the question was sent, given only when the question names no "
    "focus document. It never narrows the search: places the answer names without a document are drawn on "
    f"it. Sent only to a server whose hello accepts '{BESIDE_DOCUMENT_FIELD}'."
)
