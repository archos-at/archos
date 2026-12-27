# Connect your agent

Your own AI assistant (Claude, ChatGPT, Cursor or any other client that speaks
MCP) can work in ARCHOS for you, with your rights: in your office's projects,
documents, reviews, tasks and conversations, with ARCHOS's building-law
knowledge and BIM analysis, and by asking ARCHOS itself. It asks you before it changes or deletes anything, and ARCHOS never gives
it more than you have. How the server works underneath:
the agent surface and
ADR-0122.

You find the short version, with the address to copy, in **Profil → Agent
verbinden**.

## Before you start

Two things must be true, and the profile section tells you which is missing:

1. **Your organization has switched agent access on.** It is off by default and
   is set per organization (the `agent-mcp` feature flag in WorkOS). Without it
   the section shows a notice instead of the address, and a connected client is
   refused with „not enabled for your organization“.
2. **This ARCHOS installation has the external sign-in set up.** That is a
   one-time step by whoever operates the installation
   (WorkOS dashboard setup).
   If it is missing, no assistant can connect, whatever your organization chose.

## The address

Every client needs the same address of ARCHOS's MCP server:
`https://<your ARCHOS address>/api/mcp`, for example
`https://app.archos.tech/api/mcp`. The profile section shows yours with a copy
button.

## Connect a client

Menus move around between releases. If a name below does not match what you see,
look for „connectors“, „MCP servers“ or „tools“ in the client's settings.

The name you give the server in a client is only a label. An assistant you
connected under the product's former name keeps working as it is; rename it in
the client whenever you like.

### Claude (claude.ai and Claude Desktop)

1. Open **Settings → Connectors**.
2. Choose **Add custom connector**.
3. Paste the address and name it ARCHOS.
4. Sign in with your ARCHOS account when the browser opens.

### Claude Code

```bash
claude mcp add --transport http workspace https://<your ARCHOS address>/api/mcp
```

Start Claude Code, type `/mcp`, pick `workspace` and sign in in the browser.

### Cursor

Add the server to `~/.cursor/mcp.json`, or to `.cursor/mcp.json` in a project:

```json
{ "mcpServers": { "workspace": { "url": "https://<your ARCHOS address>/api/mcp" } } }
```

Cursor starts the sign-in the first time it uses the server.

### ChatGPT and other MCP-capable clients

Where a plan offers connectors for MCP servers (in ChatGPT, often behind
developer mode), add a new one, paste the address and choose OAuth as the
sign-in. The same goes for any other client: add a **remote** MCP server over
HTTP with OAuth sign-in. A client that cannot sign in with OAuth cannot connect
yet.

## What happens at sign-in

1. The client calls the address and learns that it must sign in. It opens your
   browser.
2. You see the usual ARCHOS sign-in (WorkOS). If you belong to more than one
   organization, **choose the organization** the assistant should work in. The
   connection is bound to that one organization.
3. You allow the client. It receives a token that works only for ARCHOS's server.
4. From then on the client acts as you. ARCHOS looks up your role and permissions
   again on every call, so a change in your role applies at once, not when the
   token expires.

## What your agent can do

Whatever you can do in ARCHOS, within your rights: open and search your projects,
read, upload and file documents, handle Freigaben, read and
write Anmerkungen, create and update Aufgaben, and work through your inbox. It
sees only what you can see: a project you are not a member of, or a folder
restricted to other people, does not exist for it.

## ARCHOS's proposals, as cards in your assistant

When ARCHOS has proposed a change (a file move, a note to remember, an action
in a project), your assistant can show it to you as **ARCHOS's own card**,
right in your conversation: what the change would do, what it touches, every
value in full, and **Apply** and **Discard**. Ask it, for example, „Show me
what ARCHOS proposes for the Lindengasse project“.

- **You press the button, not the assistant.** In an assistant that shows the
  card, its buttons are yours: the assistant keeps them from its model, as MCP
  Apps requires. Applying runs the change as you, with your rights, exactly as
  the button in ARCHOS does: if you may not decide it, the card says so and
  nothing changes.
- **When the assistant wants to decide it itself.** If your assistant tries to
  apply or discard a proposal on its own, ARCHOS asks you first in the
  assistant's chat, where the assistant supports such questions (MCP's
  elicitation, in clients on the 2026 protocol). Older clients cannot carry the
  question; there the assistant cannot decide a proposal, so use the card's
  buttons or decide it in ARCHOS.
- **The card looks like your assistant.** It takes your assistant's colours,
  font, light or dark mode and language, and keeps ARCHOS's layout and words.
- **Which assistants show it.** Claude (claude.ai and Claude Desktop), ChatGPT,
  VS Code and other clients that support MCP Apps. Cursor shows it from
  version 2.6, with occasional display problems in some versions. Everywhere
  else the proposal arrives as text; decide it in ARCHOS, or tell your
  assistant to if it can carry ARCHOS's question to you. An assistant that says it shows MCP Apps gets the card;
  one on the 2026 protocol that does not say so gets only the text.
- **An old conversation.** When you reopen a conversation, the card reads the
  proposal again, so one decided in the meantime shows as decided.
- **One kind is decided in ARCHOS.** A change to the project context (its
  facts) is compared with the current values, which only ARCHOS can show. The
  card says so; open the project in ARCHOS to decide it.
- **More than proposals.** The same assistants show seven more views, when you ask
  for what they draw. Two versions of a plan, laid over each other under
  a slider, with each change numbered and shown before and after; a press keeps a
  change as an open point on the new sheet. What an answer
  from ARCHOS rests on: press a number in the text and the cited passage opens,
  marked on its page. The building model, with the elements you asked about in
  colour: which doors are too narrow, where the rooms of a storey lie. A PDF
  drawing with what was measured outlined on it: a clear width, or every room
  beside the area its stamp prints, with the ones that differ in red. A press
  keeps the measurements on the drawing. A site from a DXF, such as a cadastral
  extract: the parcel, its buildings, their distance to each boundary and what
  stays inside the setbacks, which you can change to see what is left. The
  open points of a project as pins on their plan, which you accept, settle or
  dismiss with a note. And the project's folders, to drop files from your
  computer onto: they go straight to ARCHOS, not through the assistant.
- **Checking your assistant's own answer.** When your assistant answers from your
  documents itself, ask it to check its quotes. The same view then shows which
  ones stand word for word in the document, on which page, and which do not.
  A right quote can still be read wrongly: the check compares words.
- **Asking on.** "Ask about this" on a passage, a change, a point or a building
  element puts it into the chat, in assistants that allow it.
- **A colleague was faster.** If someone decided the proposal in the meantime,
  the card shows who decided and when instead of an error.

## Ask ARCHOS

Your agent can also ask ARCHOS itself, the way you would ask a colleague who
knows the office's documents, the project's files and building law. ARCHOS
answers as you, with your rights, and may file a document while it answers
(ADR-0124).

- **Your organization switches it on.** Asking ARCHOS is a second switch,
  `agent-requests`, beside agent access. Each question is an ARCHOS answer like one
  you type, paid from your and your organization's AI budget. Without the
  switch the agent is told „Asking ARCHOS from another agent is not enabled for
  this organization“.
- **How the agent asks.** Over MCP it calls `agent-ask` with the
  question and, if it is about one project, the project's id. Without the
  project ARCHOS answers for the office as a whole and does not read any
  project's files, so name it whenever the question is about one. ARCHOS answers within
  about 40 seconds; a longer answer comes back as „working“ and the agent reads
  it a little later with `agent-ask-get`. To follow up, the agent passes the
  conversation of the first question.
- **About one plan, or one place on it.** The agent can name the document the
  question is about, and a place on one of its pages as an outline, the way you
  frame a place in ARCHOS. ARCHOS then looks at that place first and answers
  about it, in the document's project. A document you may not read is not
  found, and one from another project than the conversation is refused.
- **You can read along.** Every question your agent asks lands in a private
  conversation of yours in ARCHOS, with ARCHOS's answer, like one you typed.
  Nobody else sees it unless you share it. A new conversation without a
  project lands under Persönlich, where ARCHOS may also read your Meine Ablage;
  the agent can pass `personal: false` to keep it out of Persönlich. A
  follow-up stays where its conversation is: `personal` does not move it.
- **ARCHOS does not ask itself.** ARCHOS, inside the product, cannot use this to
  ask ARCHOS, and an answer ARCHOS is giving to your agent cannot start another
  one.

### Agents that speak A2A

Agents built on the Agent2Agent protocol (A2A) reach the same thing without MCP.
ARCHOS's agent card is at `https://<your ARCHOS address>/.well-known/agent-card.json`
and the endpoint is `https://<your ARCHOS address>/api/a2a` (A2A 1.0, and 0.3 for
older clients). Sign-in is the same as for MCP: the agent signs in with your
ARCHOS account and asks for the token for `https://<your ARCHOS address>/api/a2a`
(a token for `…/api/mcp` works too).
A task is one question to ARCHOS; its `contextId` is the conversation, so a
follow-up sends it back; the answer is an artifact, and so is each document
ARCHOS filed. Agent access (`agent-mcp`) and `agent-requests` must both be on.

## What stays with you

- **Reading, changing and deleting are separate tools.** ARCHOS offers your
  assistant one tool that only reads, one that adds and edits, where an edit
  replaces what stood there, and one for what takes something away, replaces a
  whole content with no way back (a project profile, a design system, a skill,
  the office's standing instructions) or changes who may do what. An assistant
  that asks before it uses a tool lets you allow each of the three on its own.
  ARCHOS decides which of the three an action belongs to, and runs it with no
  other. A script that only reads has a tool of its own too.
- **Allowing changes for good has a limit.** A few writes that ARCHOS's own
  chat applies at once stay with the changing tool although they lose what stood
  there: replacing the whole text of a draft, taking back suggestions a document
  reading recorded, and calling a connected outside service, which does whatever
  that service's tool does.
- **Read what the assistant shows before you confirm.** A few actions, such as
  applying a proposal, also need your own yes from ARCHOS; what cannot be undone
  says so.
- **An assistant that already uses ARCHOS** sees the new tools the next time it
  connects. Permissions you set for the former single tool do not carry over,
  also not a block: if you had blocked it, the three new tools are not blocked,
  so set each of them again.
- **Access changes stay in ARCHOS.** Sharing a document or a chat, setting who
  may open a folder, defining a role, letting a held file through and lifting a
  legal hold are not available to connected agents yet.
- **How ARCHOS itself works stays in ARCHOS.** An agent does not change your
  organization's settings, standing instructions, models, API keys, budgets,
  upload screening or retention policies, does not switch web search, and does
  not touch your own notification settings or read marks. You set those in
  ARCHOS. Things your assistant already does itself (searching the web, looking
  up an address, formatting a citation) it does with its own tools.
- **No more than you have.** An agent never gets rights you lack.

## Revoke access

- **Yourself:** remove or disconnect the ARCHOS connector in the client (in
  Claude: Settings → Connectors; in Claude Code: `claude mcp remove workspace`; in
  Cursor: delete the entry from `mcp.json`), or sign out of the server in the
  client's MCP settings.
- **Everyone in the organization:** an administrator has agent access switched
  off for the organization. Connected clients are refused on their next call.
- **Leaving the organization:** a person who is removed from the organization
  loses the agent's access with it, on the next call.

## Troubleshooting

| What you see | What it means | What to do |
|---|---|---|
| **401** or „sign in again“ | The client has no valid sign-in, or it expired | Sign in again in the client (Claude Code: `/mcp`, pick `archos`) |
| **403** „Agent access (MCP) is not enabled for this organization“ | Your organization has not switched agent access on | Ask an administrator. The profile section says the same |
| **403** „You are not a member of this organization“ | You are no longer a member of the organization the connection was made for | Check your membership. If you belong to another organization now, remove the connector and connect again, choosing that one |
| **403** „The token is not bound to an organization“ | You signed in without choosing an organization | Connect again and choose the organization when asked |
| **503** | The external sign-in is not set up on this installation | Tell whoever operates ARCHOS |
| **403** „Asking ARCHOS from another agent is not enabled for this organization“ | Agent access is on, asking ARCHOS is not | Ask an administrator to switch on `agent-requests` |
| An ask ends „rejected“ with „budget“ | Your, the project's or the organization's AI budget is spent | An administrator raises it under Organization → Usage & budgets |
| An ask ends „rejected“: „ARCHOS is still answering in this conversation“ | The agent asked again in a conversation where ARCHOS had not finished | Wait for the first answer (`agent-ask-get`), then ask again, or ask in a new conversation by leaving out `conversationId`. An ask never interrupts a running answer |
| A proposal arrives as text, not as a card | Your assistant does not render MCP Apps, or it showed the text first | Ask it to show the proposal with `proposal-get`, or decide it in ARCHOS |
| The profile shows no address | Agent access is off for your organization, or the installation is not set up | Read the notice in the section |
