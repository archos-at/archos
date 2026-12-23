from __future__ import annotations

REPLY_IN_THREAD_FIELD = "user_message.reply_in_thread"
REPLY_IN_TRIGGER_THREAD_FIELD = f"{REPLY_IN_THREAD_FIELD}.trigger"

REPLY_IN_THREAD_ABOUT = (
    "Post the answer as the agent's reply in the thread of focus_region.annotation_id, else of "
    "trigger.annotation_id, readable by everyone who can read the document. Ignored without either. Sent "
    f"only to a server whose hello accepts '{REPLY_IN_THREAD_FIELD}', and without a "
    f"focus_region.annotation_id only to one that accepts '{REPLY_IN_TRIGGER_THREAD_FIELD}'."
)
