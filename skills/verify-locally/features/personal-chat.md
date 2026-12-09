# Personal chat

A person asks the agent something outside any project. The question and the
conversation are kept; the answer streams in and the chat gets a title.

## Sub-features

- `chat-new` starts an empty chat.
- `chat-send` sends a message and keeps the conversation.
- `chat-answer` shows the answer, or the failure when no model can answer.

## How to get to it (user POV)

- `New chat` in the sidebar (personal mode).
- `/app/personal/chat?new=1`; `/app/personal` and `/app` lead here too.
- Enter or Ctrl+Enter in the composer sends.

## Driving it with agent-browser

Preconditions:

- For an answer: `OPENROUTER_API_KEY` with credit in the shell that ran `task local:up`, a model (`scripts/local-stack/local-stack.sh model <id>`) and `scripts/local-stack/local-stack.sh zdr off`. Without them the journey ends at the failure below, which is still a journey to prove.

- **New chat.** `agent-browser open 'http://localhost:3000/app/personal/chat?new=1'`, then `agent-browser wait --fn "!location.search.includes('new=1')"`. The greeting names anna; the draft is ready once `?new=1` is gone.
- **Type.** `agent-browser find label "Chat message input" fill "Welche Abstandsflächen gelten in Wien?"`. `Send message` becomes enabled.
- **Send.** `agent-browser find role button click --name "Send message"`, then `agent-browser wait --fn "location.search.includes('session=')"`. The URL is `/app/personal/chat?session=<id>`.
- **Answer.** With a model, the answer streams in. Without one: `agent-browser wait --text "Bei der Recherche zu Ihrer Frage ist ein Fehler aufgetreten"`.
- **Side effect.** `curl -s -H "cookie: wos-session=$COOKIE" "http://localhost:3000/api/conversations/<id>/messages"` holds the question as `user` and the answer, or the failure text, as `assistant`.

## Gotchas

- Text typed before `?new=1` leaves the URL is wiped when the draft starts, and `Send message` stays disabled.
- Without `?new=1` the page resumes the newest personal chat.
- The failure text is German whatever the interface language; the cause is in `logs/chat.log` of the stack directory.
- The title needs a model; without one the rail row stays pending.

Explore from: `/app/personal/chat?new=1`.
