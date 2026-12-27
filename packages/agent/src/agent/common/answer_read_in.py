from __future__ import annotations

from typing import Literal

AnswerReadIn = Literal["cad_window", "phone", "wide_screen"]

ANSWER_READ_IN_FIELD = "user_message.answer_read_in"
ANSWER_READ_IN_ABOUT = (
    "Where the asker reads the answer, as the page knows it when the question is sent: cad_window is a narrow "
    "window inside the CAD program, beside the open model; phone is a phone-width screen; wide_screen is anything "
    f"wider. Absent: not known, as for every headless sender. Sent only to a server whose hello accepts "
    f"'{ANSWER_READ_IN_FIELD}'."
)
