# Feature map

The journeys an agent drives to prove the workspace works, one file per
feature. Read this index, then the feature your change touches, and drive every
entry point its file lists.

## Baseline

- The local stack is up and the doctor in `SKILL.md` passes. `$APP` is its address and `$COOKIE` a session of anna (`SKILL.md`, Launch).
- Signed in as anna (`admin` of Büro Testwerk), interface in English. An exploration may have switched it to German; match both languages then, or start a fresh stack.
- A fresh office: no projects, notes or chats. Each journey makes its own data.
- `agent-browser` is signed in as anna (`SKILL.md`, Drive).

## Proof

- The screen after each action, and the side effect read back with curl.
- A journey that cannot finish on this stack reports the failure and the
  missing precondition. It is never shortened until it passes.

## Each feature file

An H1 and a paragraph on what the user gets, then three sections in this order:
`Sub-features`, `How to get to it (user POV)`, `Driving it with agent-browser`
(starting with `Preconditions:`; what a step answers when it is refused stands in
that step). Explore start paths for `task local:explore` are in each file's last
line.

## Features

- [Projects](projects.md): create a project and land in its setup.
- [Memory](memory.md): add a personal note, see it after a reload, and not as bert.
- [Personal chat](personal-chat.md): start a chat, send a message, see the answer or the failure.
- [Office library](office-library.md): upload a document to the office's shelf.
- [Pages](pages.md): start a page, write in it, link it, mark its words, and see the agent's edit.
