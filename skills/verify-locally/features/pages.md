# Pages

A page is a document people write in the app. It is stored as Markdown and
never shown as such. The agent writes in the same pages through its operations.

## Sub-features

- `page-new` starts a page and puts the cursor in its title.
- `page-write` writes, adds elements with `/`, links with `@`, and saves by itself.
- `page-inside` puts a page inside a page and shows what links to it.
- `page-mark` sets an Anmerkung on words and asks the agent about them.
- `page-agent` shows the agent's edit, kept or undone with one click.
- `page-import` turns a Notion export into pages.

## How to get to it (user POV)

- `New page` in a project's `Files`, in `My files` and in the `Office library`.
- `/app/projects/<id>/files?doc=<page id>` opens one.

## Driving it with agent-browser

Preconditions:

- A project, created by the journey in `projects.md`.
- `LOCAL_STACK_FLAGS=collaboration,agent-requests` exported for `task local:up` and for `task local:session`: people in the `@` menu need the first, `page-agent` both.
- Select words with the mouse. A selection made by script does not reach the editor.

- **Start.** `agent-browser click '[data-testid="files-add"]'`, `agent-browser click '[data-testid="files-new-page"]'`, then `agent-browser wait '[data-testid="page-body"]'`. Type the title and press Enter: the cursor is in the text. `[data-testid="page-saving"]` reads `Saved` within two seconds of the last key.
- **Elements.** `/` opens `[data-testid="page-caret-menu"]`; `/callout` and Enter makes a `[data-testid="page-callout"]`. `# `, `- `, `[] ` and `> ` at the start of a line make a heading, a list, a to-do and a toggle.
- **Links.** `@` and part of a name, then Enter. The other page then lists this one under `[data-testid="page-linked-from"]`.
- **Inside.** `/page` and Enter creates a page in this one and opens it; `[data-testid="page-parent"]` leads back.
- **Mark.** Drag over words: `[data-testid="page-annotate"]` sets an Anmerkung, `[data-testid="page-ask"]` opens the chat with the words attached. Change some of the marked words and reload: the mark is still on them.
- **Agent.** Ask the agent to add a paragraph while the page is open. With `LOCAL_STACK_LLM=fake` no answer edits a page. `[data-testid="page-agent-edit"]` shows what is new and what left; `page-agent-undo` brings the old text back.
- **Import.** `agent-browser upload '[data-testid="project-upload-input"]' /path/to/export.zip` with a ZIP from Notion's `Markdown & CSV` export opens `[data-testid="page-import-dialog"]`; `page-import-start` creates the pages and `page-import-open` opens the top one.
- **One page of another tool.** The agent sends the text a Notion fetch answered, unchanged, as `markdown` of `document-upload` `as: page`; the page opens with real blocks and the answer lists `leftOut`.
- **Card.** In the files, a page's card shows its first blocks (`[data-testid="page-miniature"]`). Write in the page and close it: the card shows the new text at once.
- **Settling.** A page that was quiet for two minutes becomes the current revision with the next sweep: `task local:sweep -- page-settling`.
- **Side effect.** `curl -s -H "cookie: wos-session=$COOKIE" http://localhost:3000/api/documents/<page id>/page` answers the text, its `standing` and its links.

Explore from: `/app/projects/<id>/files`.
