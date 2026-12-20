# Memory

A person keeps notes the agent reads in every conversation: preferences,
facts about how they work. The notes are theirs alone; a colleague in the same
office sees none of them.

## Sub-features

- `memory-add` adds a note with a kind and text.
- `memory-persist` shows the note after a reload.
- `memory-private` shows nothing of it to another member.

## How to get to it (user POV)

- The user menu (bottom of the sidebar): `My memory`.
- Profile: the memory link (`[data-testid="profile-memory-link"]`).
- The `noted` chip under an answer that saved a note.
- `/app/memory`.

## Driving it with agent-browser

Preconditions:

- None; no model is needed.

- **Open.** `agent-browser open http://localhost:3000/app/memory`, then `agent-browser wait '[data-testid="personal-memory-panel"]'`. A fresh person sees `No notes yet`.
- **Add.** `agent-browser find role button click --name "Add note"`, then `agent-browser fill '#personal-memory-add-content' "Verify: plans in 1:100"`, then `agent-browser find role button click --name "Add" --exact`. The toast `Note added.` shows and a `[data-testid="personal-memory-note"]` holds the text.
- **Persist.** `agent-browser reload`, then `agent-browser wait --text "Verify: plans in 1:100"`.
- **Side effect.** `curl -s -H "cookie: wos-session=$COOKIE" 'http://localhost:3000/api/user/memory?limit=200'` has the note in `items`.
- **Private.** `task local:smoke` drives anna and bert end to end; or mint bert's cookie (`task local:session -- bert`), set it, open `/app/memory`, and the text is absent.

## Gotchas

- While the add form is open the `Add note` button is hidden from the accessibility tree.
- Text that looks like an IBAN, a key or another secret is refused with a toast; use plain words.
- A note equal to an existing one is not added twice: the toast says it is back at the top.

Explore from: `/app/memory`.
