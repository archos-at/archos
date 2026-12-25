from __future__ import annotations

from typing import Annotated

from pydantic import Field

ASKED_ON_COMPUTER_FIELD = "user_message.asked_on_computer"
ASKED_ON_COMPUTER_ABOUT = (
    "The asker's connected computer whose CAD program the question was typed in, by its id in the workspace's "
    "list of the asker's computers. Absent where the page is not inside the CAD program or does not know the "
    f"computer. Sent only to a server whose hello accepts '{ASKED_ON_COMPUTER_FIELD}'."
)
COMPUTER_ID = r"^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$"

AskedOnComputer = Annotated[str | None, Field(pattern=COMPUTER_ID, description=ASKED_ON_COMPUTER_ABOUT)]
