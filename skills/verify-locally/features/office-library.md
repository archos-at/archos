# Office library

The office's shared shelf: standards, templates and references every project
can cite. An admin uploads documents; once read, the agent cites them.

## Sub-features

- `shelf-open` shows the library and its folders.
- `shelf-upload` uploads a file and lists it.

## How to get to it (user POV)

- `Office library` in the sidebar.
- The keys `g` then `a`.
- `/app/office-shelf`.

## Driving it with agent-browser

Preconditions:

- Anna manages the library (`org:office_shelf:manage`, an admin's).
- Object storage for the upload. The local stack starts none, so on it this journey ends in a failed upload row: that failure is the expected result here, and the reason to verify the rest on dev.

- **Open.** `agent-browser open http://localhost:3000/app/office-shelf`, then `agent-browser wait '[data-testid="office-shelf-header"]'`. The heading reads `Office library`.
- **Upload.** `agent-browser upload '[data-testid="project-upload-input"]' /path/to/plan.pdf`. A `[data-testid="upload-row"]` appears in `[data-testid="upload-tray"]`.
- **Result.** With storage, the row finishes and a `[data-testid="file-list-row"]` names the file. On the local stack the row's `data-phase` is `failed` within a second and it reads `The upload failed.`
- **Side effect.** `curl -s -H "cookie: wos-session=$COOKIE" 'http://localhost:3000/api/documents?scope=office_shelf'` lists the file; after the local failure `documents` is `[]`, so nothing half-stored is left behind.

## Gotchas

- The file input is hidden and always in the DOM while the uploader renders; upload to it directly instead of through the `Upload` menu.
- A name already on the shelf opens a conflict dialog; a folder opens its own dialog.
- `“<name>” is now in Office library — citable` needs ingestion, which the local stack does not run.

Explore from: `/app/office-shelf`.
