# Files the agent makes, in the chat

How a Word, Excel, PowerPoint, PDF, SVG, PNG or CSV file the agent made with
code (`execute`, [agent-code-execution.md](agent-code-execution.md)) reaches the
person who asked for it. The Markdown draft keeps its own card; this is its
sibling for real files. [design-language.md](design-language.md) wins wherever
the two disagree; for shape, elevation and status colour the design system in
`packages/brand/` wins over both (ADR-0192).

## The scene

An architect writes „Mach mir die Flächenaufstellung als Excel“. While the
agent works, the turn's status names the file it is making („Excel-Tabelle
wird erstellt: Flächenaufstellung.xlsx …“, [In der Herleitung](#in-der-herleitung)).
The answer arrives with a card that looks and acts
like a file, not like a chat message. Only a file the agent presents
(`present_draft`) or files gets one: the data it keeps for itself while working
stays out of the chat.

- **A sheet with its first page.** The workbook's first sheet as LibreOffice
  prints it, a Word file's first page, a PDF's first page, an image as itself.
  When no page can be drawn, the sheet keeps the format's glyph and code
  (XLSX), so the card is complete either way.
- **What it is, in one look.** The file's name, then one meta line: format code,
  size, and the version once the same path was written again („XLSX · 9 kB ·
  v2“). „Entwurf in diesem Chat“ above it and „Von {productName} erstellt“
  under it: the file is labelled as an AI draft before anyone opens it.
- **Three actions.** „Öffnen“ shows every page in the document viewer the rest
  of the app uses. „Herunterladen“ gives the original file. „Ins Projekt
  ablegen“ is the one ink press, and it asks where and under what name first
  (below).
- **Where it goes, and what it is called.** „Ins Projekt ablegen“ opens a
  small save dialog, a simplified Windows „Speichern unter“: the name on top,
  prefilled with the card's title, its extension („.xlsx“, „.md“ for a
  Markdown draft) beside the field and not editable away; under it „Ablegen
  in“ with the path as a breadcrumb („Alle Dateien › 02 Einreichung“) and the
  folders that lie there, one press to open one. The file goes where the
  reader stands, the project root included. „Neuer Ordner“ makes a folder
  where the reader stands and steps into it. A folder the reader may only read
  is marked „Nur lesen“, can be opened to reach a folder inside it, and keeps
  „Ablegen“ locked with the reason. On a phone it is the bottom sheet every
  dialog becomes.
- **After filing, the project is the truth.** Wer ablegt, segnet ab: the
  person who files the file signs it off, as with their own upload, so it
  lands `published` and needs no Freigabe. The card says „Im Projekt“ and
  „Liegt in „Protokolle““ (the folder chosen; „Alle Dateien“ for the root),
  keeps „Von {productName} erstellt“, and offers „Im Projekt öffnen“: the
  first press opens the file beside the conversation, a press while it is
  already there goes to it in the project's Ablage, so no press is ever
  without effect. A press anywhere else on the card opens it too (a draft not
  yet filed opens its preview). It shows
  no review state and no „Zur Freigabe einreichen“. The conversation's copy
  steps back: no second download of bytes that are not the filed, AI-marked
  ones.
- **One card per file.** When the agent rewrites the same file in the same
  turn, the card turns to v2; it does not stack a second card.
- **Honest refusals.** A CSV cannot carry the AI marking in its bytes, so it
  cannot be filed. The card says so in one sentence and offers the way that
  works: „Als Excel anfordern“ puts the request into the composer.
- **How it was made** (not built yet, [below](#deliberately-later)). An
  architect is liable for what leaves the office. A quiet „Mit Code berechnet“
  under the file, opening the script and its output, answers „where does
  92,87 m² come from“ without leaving the card.

Colour stays a verdict (design language, principle 7): the format is told by
its glyph and code, never by a Word blue or an Excel green.

## In der Herleitung

The architect asked for a file, not for a program. The status line and the
Herleitung say what is happening to *the file*, in the office's words, and
nothing in them says that code ran.

**The phases a file goes through**, as the person sees them:

| Phase | Live status line | Herleitung row, expanded |
|---|---|---|
| Preparing (the turn before the run starts, while the agent may read an `office-*` skill) | „Bereitet die Arbeit vor …“ (`status.action.codeRun`) | „Vorbereitet“ |
| Making a new file | „Excel-Tabelle wird erstellt: Raumbuch.xlsx …“ (`fileMake`) | „Erstellt“ |
| A retry after a failed attempt | „Excel-Tabelle wird erstellt: Raumbuch.xlsx – noch ein Versuch …“ (`fileRetry`) | the same „Wird erstellt …“, with „wird noch einmal versucht“ while it runs |
| Revising a file that was already there | „Raumbuch.xlsx wird überarbeitet …“ (`fileEdit`) | „Überarbeitet“ |
| Reading the file back to check it | „Raumbuch.xlsx wird geprüft …“ (`fileCheck`) | „Geprüft“ |
| Several files in one run | „2 Dateien werden erstellt …“ (`filesMake`) | one row per file |
| A calculation with no file | „Rechnet …“ (`calculation`) | „Berechnung · Ergebnis: Summe 92,87“, its documents under „Grundlage:“ |
| Ready | (the file card arrives) | „Liegt als Entwurf in diesem Chat“ |

The files and calculations of a turn are one step on the Herleitung's spine,
numbered on from its searches and standing before the Basis, its node a ring
like theirs and its name „Dateien“, „Berechnungen“ or „Dateien und
Berechnungen“ (the `files` node of `build-graph.ts`). A turn that only made a
file is that one step, without the question above it. It is never a block of
its own under the graph: in 2026-12 the owner found the separate ruled section
with its own heading read as a different product.
Collapsed, each file is one line: „Raumbuch.xlsx erstellt · 2 Schritte“, the
steps being the phases above; the Herleitung's header adds „1 Datei erstellt“.
A press opens the phases (Radix Collapsible, a fade with a 4 px rise on
`motionQuick`, instant under reduced motion); a running phase breathes like a
running search row.

**Rules.**

- Never show code, „Skript“, „JavaScript“, isolate, sandbox, stderr or the
  tool's name. The technical record stays in the developer view
  („Zwischenschritte“, `showTechnicalReasoning`) and in Langfuse (`execute.run`).
- A failed attempt the agent retries is not an error: it is the same phase,
  still running. Only the last attempt of a settled turn decides.
- A final failure says in plain words what could not be made („Raumbuch.xlsx
  konnte nicht erstellt werden“, „Die Datei ließ sich diesmal nicht
  fertigstellen.“) and offers „Noch einmal versuchen“, which puts the request
  into the composer. The Herleitung's header carries the warning pill
  („1 Datei nicht fertig“).
- A file the code wrote but the run did not keep is a failure row, never
  „Erstellt“: too large for the chat's files (said in words, with no retry), or
  not written. A path the code only read is never a failure, nor a file
  rewritten with the same bytes. The settled row names the files the run
  actually kept, also when the code built the path from a template.
- A duration shows only from 10 s.
- A calculation's result is shown only when it is short (a number, or up to
  three named numbers), written the office's way; anything longer is the
  answer's to explain. Its documents open at their first page, as a read row's
  document does.

**Where the names come from.** The `execute` tool emits one status step per
run (slot `file-run:<id>`, `tools/execute/progress.py`). At the start it reads
which `/workspace/` paths the module names (a path inside `readFile(…)` is a
read, any other a write; `/workspace/in/` is an input) and whether each is
already in the working directory, and picks the key and its `file` and
`format` values; it counts the attempt from the turn's earlier runs on the same
files. At the end the same step carries `status`, `made`, `changed`,
`elapsed_ms`, a short `result`, and the input `documents` with their
`document_ids`. The module's source and its stderr never leave the tool. The
browser groups the steps by file (`ui/features/chat/lib/file-work.ts`) and
draws them (`FileWorkList`) as the `files` step of the graph; for a turn
that only made files the question, which would stand over nothing, stays out. Examples on
`/dev/derivation-files` (`?variant=live`, `settled`, `failed`, `&open=1`).

**Deliberately later.** Filing („Im Projekt abgelegt“) as a phase of the row:
`file_draft` carries no file name on its step yet. Linking a row to its file
card in the answer.

## What this change ships

- **The file card** (`FileDraftCard`), chosen by `AnswerCards` for every
  `document_draft` card whose path is not Markdown. Thumbnail sheet, name, meta
  line, authorship, state, and the actions above; keyboard reachable (the
  thumbnail is a button named „{Name} öffnen“), screen-reader names for the
  card, the format and the page image; phone width stacks the actions full
  width. The Markdown card shares its filing state through `useDraftFiling`.
- **Preview.** `GET /api/conversations/[id]/draft/rendition?path=` answers a
  PDF: a PDF draft as it is, an Office draft made into one by the file service
  (`files.pdf` in `bff/conversations/draft-rendition.ts`, a 45 s budget; `503`
  while the service cannot make one, `502` when this file cannot be made into
  one), cached in memory per
  organization, conversation and content hash, with an ETag. The card draws page
  one with pdf.js once it scrolls into view (`useFileThumbnailState`, shared with
  the mail attachments). Images come from the download route. CSV and other text
  open in the text preview dialog as a table or plain text. An HTML draft is a
  live view in the card, in a sandboxed frame (`GET /api/conversations/[id]/draft/view?path=`,
  answered only to an iframe; [ADR-0207](../adr/0207-the-agent-shows-html-views-in-a-sandboxed-frame.md)).
  The download route still answers HTML as `text/plain`.
- **Download.** `GET /api/conversations/[id]/draft/download?path=` streams the
  bytes from the agent host's `?raw=true` with the type from the extension, an
  attachment disposition, `nosniff` and a sandboxing CSP (an SVG's script never
  runs on the app's origin), capped at 25 MB.
- **Filing.** `fileConversationDraft` reads the bytes and files them through
  `fileAgentFileDraft` (the server function of the internal `create_file` op,
  with the output check and the AI marking), in the person's session. An SVG the
  store kept as text goes the same way. CSV, JSON, HTML and other text are
  refused with `422 not-fileable` before anything is read. The answer names the
  folder it went to (`folderId`, `folderName`; `null` for the root).
- **The chosen folder and name.** The route takes `folderId` (`null` for the
  root; left out, the default `Berichte` as before, which is what the agent's
  own `file_draft` still does) and `name`. `fileGeneratedDocument` refuses a
  folder that is not on this project's shelf with 404 and checks
  `requireFolderWrite` on the chosen folder (or the root) before anything is
  rendered. The name loses control characters and slashes, and its extension is
  set to the draft's real type (`filedExtension`: a Markdown or text draft files
  as `.md`), so „Plan.docx“ for a workbook files as „Plan.docx.xlsx“; an empty
  name is a 400. The same-name check (409, then `force`) looks in the chosen
  folder only; without a folder it stays project-wide. „Trotzdem ablegen“
  repeats the chosen folder and name.
- **The dialog is shared.** `SaveToProjectDialog`
  (`ui/features/documents/save-to-project.ts`) takes a project, a file name and
  its extension and answers `{ folderId, folderLabel, name }`; it loads the
  project's folders itself, or takes them as `knownFolders` from a caller that
  has them. Nothing in it knows the chat, so an upload or an export can use it.
  Examples on `/dev/save-to-project`.
- **One card per path per turn.** `emit_draft_card` replaces the turn's earlier
  card for the same path.
- **A link in the answer.** The agent links a file it made by its path
  (a Markdown link to `/drafts/Raumbuch.xlsx`; `/workspace/…` is read the
  same way). The answer draws it as the file reference every other file gets, and a
  press downloads the draft through the download route (`draftDownloadHref` in
  `ui/features/chat/lib/draft-links.ts`, `DraftFileReference` in
  `FileReference.tsx`). Outside a conversation such a link is plain text.
- Both routes are operations (`conversation-draft-download`,
  `conversation-draft-rendition-get`), offered to outside agents.
- Examples on `/dev/document-draft-card`.

## After filing, and later turns

- **Seit dem Ablegen geändert.** A filed card whose draft was written again
  says so and offers „Im Projekt aktualisieren“, which writes the new bytes
  into the same document as its next published Fassung. A view of that
  document held open beside the chat shows the new Fassung at once; every view
  draws the version whose content hash it was given (`useShownVersion`).
- **A person changed it in the project.** The card says so in one sentence,
  with the Fassung's number, and offers „Trotzdem als neue Fassung ablegen“ and
  „Als eigene Datei ablegen“ (the save dialog, as for a first filing); nothing is
  written until the person chooses.
- **A file made from a project document.** The save dialog opens in that
  document's folder and offers „Als eigene Datei ablegen“ (chosen) and „Als neue
  Fassung von {Name} ablegen“ with an Änderungsvermerk; the agent makes a new
  Fassung only when the person asked for it. Without a source the dialog opens in
  „Berichte“ when it exists, the folder the agent's own filing uses.
- **A newer version in a later turn.** The card of an earlier answer says
  „Inzwischen überarbeitet“ and offers neither „Öffnen“ nor „Herunterladen“,
  which would serve the newer bytes.
- **Entwurf löschen.** The card's menu deletes the draft after a
  confirmation; a draft a run removed or a person deleted says „Entwurf
  gelöscht“. When something was filed from it, the card says it stays in the
  project and keeps „Im Projekt öffnen“.
- **Names.** A filed file keeps the dialog's name with umlauts and spaces, and
  downloads under it.

## Deliberately later

- **„Mit Code berechnet“.** The card does not know which run made the file: a
  `document_draft` card carries a path, not the `execute` call. The slice that
  closes it puts the run's id on the card and opens the script and its output
  from there. Until then the authorship line and „Entwurf“ are the label.
- **Prerendered previews.** The first look at an Office file waits for
  LibreOffice (a few seconds). Converting when the file is written, and keeping
  the rendition beside the draft, would make it instant and survive restarts.
- **A CSV table in the thumbnail.** The sheet shows the glyph; the table opens
  with „Öffnen“.
