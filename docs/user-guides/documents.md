# Document Management

Keep the office's files in folders and share them with everyone who has access to the project. ARCHOS reads each file, so its answers and tasks can cite it.

---

## Uploading Documents

Files can also reach a project by e-mail: mail sent to the project's own
address waits in its **E-Mail-Eingang** until someone files it (a member's own
mail, confirmed by their domain, is filed directly), and its text becomes an
**E-Mail-Verlauf**. See [Project mail](inbound-mail.md).

A file goes to one of two places, and the place decides who can use it:

- **The project's Ablage** — the project's file storage. Files here are shared with everyone who has access to the project and searched by every chat in it (`proj_{projectId}` collection). The Ablage's header is one row under its title: the search, **„Auswählen“**, the bin (the Papierkorb opens as a window over the page), **„Hochladen“** and **⋯**, and under it the places „Dateien“, „E-Mail-Eingang“ and „Offene Punkte“. The head stays put when you switch places: the title is „Ablage“ on each of them, the place you are in is the underlined word, and a place's own tools take the same row (on the E-Mail-Eingang „Adresse kopieren“ and „Mehr zur Adresse“, on Offene Punkte „Offene Punkte exportieren“), so only the content under the places changes. Every place starts that row with its search, in the same place and as wide: „In der Projektablage suchen …“ on Dateien, „Im E-Mail-Eingang suchen …“ and „In den offenen Punkten suchen …“ on the other two; each searches what its own place lists, and Escape clears it. Upload with **„Hochladen“** (its menu offers **„Dateien auswählen“** and **„Ordner hochladen“**, and in a project, under „E-Mails“, **„Per E-Mail senden …“** and **„Outlook-Archiv importieren …“**), or by dropping files anywhere on the file area (the foot of the upload menu says so, with the formats and the size limit); on a phone „Hochladen“ floats over the foot of the list. The Bürobibliothek has the same controls for the whole office (see [The Bürobibliothek](#the-bürobibliothek-adr-0024)).
- **Meine Ablage** — your own files (`personal_{org}__{user}` collection). Only you see them: not your colleagues, not an administrator. Open it from the rail's **„Persönlich“** side, with the same head and controls as a project's Ablage (folders, upload, preview, search, delete): over the title **„Meine Ablage“** stands „Persönlich · Nur Sie“, and when you open a folder the head stays where it is and the way to the folder is the line under it, ← one level up at its start. Your own connected agent can work in it with your rights; a project chat never draws on it. Deleting a file or a folder here moves it to Meine Ablage's own **Papierkorb**, as in a project: the toast says until when it can be restored and offers **„Rückgängig“**, and the bin glyph in the head opens the bin, which only you see. For 14 days you can restore what you deleted, to the folder it came from (or the top of Meine Ablage when that folder is gone), or delete it for good at once; a legal hold stops the final deletion.
- **A chat** — drop files anywhere over the conversation („Dateien zum Hochladen ablegen“), paste them, or pick them with the paperclip. They stay in that conversation (`s_{conversationId}` collection), and the line under their chips says so: „Dateien gehören nur zu diesem Chat, nicht zur Projektablage.“ The chips, **Dateien verwalten** and the touch menu are described in [the chat guide](chat.md#the-composer).

In a project chat that already has a file attached, **Dateien verwalten** also offers **„Hochladen nach“** with **„Projektwissen“** and **„Private Sitzung“**. It starts on „Projektwissen“, so a file added there with **„+ Datei hinzufügen“** goes into the project's Ablage, not into the chat; pick „Private Sitzung“ to keep it in the conversation. A project file listed there is deleted in the Ablage („Projektdateien löschen Sie in den Projektdateien.“), not in the dialog.

Every way of uploading takes several files at once.

In the Ablage, folders are the drill-down inside the listing, on the **„Dateien“** place: each level shows its folders first, as tiles (or rows, in the list view), then its files, each under its heading when both are there. The title stays „Ablage“ at every depth, under the project's name and who sees it („Projekt · Projektteam“). Inside a folder a line under the places names the way there („← Ablage › Abgabepläne › … › Index C“, the open folder in ink with what it holds beside it, „240 Elemente“): each step is a click back up and a drop target, ← goes up one level, and past two levels the middle folds into „…“. „Dateien“ takes you back to the top level from any folder. On a phone the folder's name is the title and the line above it names the parent folder (the levels above it behind „…“); the arrow before the title goes up one level. The level's tools stand in one row over the places: the search, then „Auswählen“, the bin, „Hochladen“ and `⋯` with the view, „Filtern und sortieren“ and „Ordner anlegen“ (on a phone all of them are in the `⋯`). Long file names keep their end: a name that does not fit two lines loses its middle („Brandschutzkonzept_Wohnha…Index-D.pdf“), never its extension. Opening a file opens it as a page over the Ablage, with the rail still beside it; on a phone it fills the screen. „← Ablage“ at the start of its head takes you back (see [The open document](#the-open-document)). Several files are selected as in Finder or Explorer, without pressing „Auswählen“ first: Shift-click selects every file between the last one clicked (or the open one) and this one, Ctrl- or Cmd-click adds or removes one file, and dragging over empty space draws a dashed box that selects every file it touches (with Shift, Ctrl or Cmd held, the box adds to what is selected). The selection bar then offers „Verschieben“. On a touch screen „Auswählen“ is the way in. The gestures work where „Auswählen“ is offered: not in a folder you may only read, not among the results of a search by content, and not while a slice of the brief is open.

### Folders

The folders are the project's filing system, and they support the full set of operations — not just creating folders.

- **Create** — **„Ordner anlegen“** behind the header's **⋯** (beside the view, Kacheln or Liste, and **„Filtern und sortieren“**) opens a name field and creates the folder in the level you are in; to nest one, open the parent first, or use **„Neuer Ordner darin“** in a folder's `⋯` menu. Enter commits, Escape cancels.
- **Rename** — the folder's `⋯` menu → **„Umbenennen …“** turns the tile or row itself into an input, pre-filled with the current name. Enter commits, Escape cancels, and a name that did not change makes no request at all. If the rename fails the row stays in edit mode with your text intact, so nothing is retyped.
- **Move** — `PATCH …/folders/{folderId}` accepts a new `parentId`; moving a folder into itself or into one of its own subfolders is refused rather than silently producing a loop.
- **Delete** — the same menu's **„Löschen …“**. The folder goes to the project's **Papierkorb** with its subfolders and documents: *"Move the folder 'Brandschutz' to the bin? Its subfolders and documents go with it. From the bin it can be restored with its access until it is permanently deleted."* The toast says until when: *"'Brandschutz' is in the bin. Restorable until 20 Oct 2026."* It is gone from every listing, search and answer at once, and restorable for 14 days from the bin in the Ablage's header, which opens the Papierkorb as a window; then it is deleted for good. A folder holding a folder you may not edit is refused. The whole story: [Deleting folders: the Papierkorb](sensitive-data-and-access.md#deleting-folders-the-papierkorb).

A single document follows the same road: **„Dokument löschen“** asks *"Delete 'Einreichplan_EG.pdf'?"*, its text says that the document goes to the project's bin and can be restored from there, the button reads **„Löschen“**, the toast says until when it can be restored, and the Papierkorb lists it by its own name and puts it back into the folder it came from. A document in the Bürobibliothek goes the same way into the Bürobibliothek's own bin (below). A file the content check holds back is deleted for good, when a reviewer deletes it: its dialog says that it does not go to the bin.

Each of these is a write in the folder. In a folder whose access list gives you only **Lesen**, the tree and the file grid mark it **Nur lesen** and offer none of them, nor upload or moving a document in or out; the route refuses them too (403, `reason: folder-read-only`). Who may read and edit a folder: [sensitive data and access](sensitive-data-and-access.md#who-may-read-and-edit-a-folder).

Renaming or moving a folder rewrites the stored path of everything beneath it in the same transaction, so a deeply nested document is never left pointing at a path that no longer exists.

**Moving a document between folders** is in the document's own `⋯` menu, under `Move to folder`. Until now a file was filed once, at upload, and stayed there: a document dropped in the wrong folder — or uploaded before the folder existed — could not be re-filed at all. Each destination is listed by its full path (`Brandschutz / Fluchtwege`), because two branches of a tree can both hold a *Fluchtwege*; the folder the document is in now carries a check and cannot be picked; and **All Files** is a real destination, so a document can be taken back out of every folder. A folder holds each name once (see [Names are unique within a folder](#names-are-unique-within-a-folder)), so a move into a folder that already holds the document's name asks first. The move also re-files the document on the assistant's side, so what ARCHOS says about where a document lives follows it immediately (see ADR-0049).

**The assistant knows your folders.** When you file a document, the folder travels
with it into the knowledge base, so the agent can answer "welche Unterlagen habe
ich in Brandschutz" from the actual filing rather than guessing from file names,
and it can search inside one folder — including everything nested under it, so
asking about `Brandschutz` also reads `Brandschutz/Fluchtwege`. Renaming or
moving a folder updates what the assistant sees too; it may take one more
question before a very recent rename shows up in its answers. Documents that were
never filed simply have no folder, and the assistant says nothing about one.

### What ARCHOS knows about a folder

Under every folder's files sits one quiet line, for example „35 von 44
Dokumenten gelesen in diesem Projekt“. When ARCHOS could not read something, a
line in ochre above the files says so too („2 Dokumente konnten nicht gelesen
werden. Ansehen“), so a long list does not hide it; „Ansehen“ lists those
files, and the line steps aside while they are listed. It covers the folder and everything
inside it, subfolders included, so you can see what has been read without
opening each folder. Click the line and the full overview opens around it; click
it again to fold it. The choice is remembered in this browser.

- The bar counts the documents by state: „gelesen“ (ARCHOS can cite them),
  „wird gelesen“, „fehlgeschlagen“ and „zurückgehalten“ (the content check holds
  them back until someone reviews them). These add up to the headline's „von N“.
  Documents kept in the files but not read for answers, for example a report
  ARCHOS wrote and filed, follow as „dazu 1 nicht in der Wissensbasis“.
  Click a state to see those documents, across all subfolders, as one list.
- „Hier sind Sie gefragt“ comes first and lists what needs you: failed documents,
  documents the content check is holding, and documents ARCHOS could not assign a
  document type. For failed documents, „Alle N erneut lesen“ reads all of them
  again. With one document the button says „Erneut lesen“. Only people who may
  change files in the folder see it.
- The other parts are folded to one line that names what they hold. Click the
  line to open one.
- „Worum es hier geht“ lists the document types („Dokumentart“) and disciplines
  („Fachbereich“) ARCHOS assigned, with the number of documents that carry each.
  Click one to see them. Below them, „Themen, die ARCHOS erkannt hat“ lists the
  topics ARCHOS found in the documents (see „Themen“ below), and for photos the
  days they were taken on, as the camera recorded it.
- „Wo es hakt“ names the subfolders where something is stuck. Click one to go
  straight there.

A document with several Fassungen counts once, as it appears in the list. An
older Fassung is never counted, never listed as failed and never read again by
„Alle N erneut lesen“.

At the top level of a project, „Was ARCHOS noch fehlt“ lists the documents the
project's intake answers say it should have, and that no file is linked to yet.
Being read is not the same as being known to be a particular document. A file
you uploaded but have not yet linked to its role still appears here, because
ARCHOS cannot tell that it is the Energieausweis until you link it.

Also at the top level, the sheet index („Planliste“) lists the drawing sheets of the project's
PDFs, one line per sheet, however the files are named: „EP-03 · Grundriss EG ·
Index C · 1:100“, then the file and its page. ARCHOS looks at every page of an
uploaded PDF once to tell what it shows (Grundriss, Schnitt, Ansicht, Lageplan,
Detail) and where its Plankopf is, and reads the Plannummer, Index and Maßstab
from the text printed in that Plankopf. What is not printed there stays empty
(„Ohne Plannummer“); ARCHOS never fills it in. When another file prints the
same Plannummer with a later Index, the line says so („Index D liegt in …
vor“), and that file is offered as the newer Fassung („Ist das eine neuere
Fassung von …?“, below), even when the two file names have nothing in common.
When ARCHOS read no Plannummer at all, it compares the new plan with the
project's existing plans by eye and offers the one that shows the same drawing
(„Die beiden Blätter zeigen dieselbe Zeichnung“); you confirm or refuse it as
any other suggestion. A scanned plan without a text layer has no Plannummer in
the Planliste. You can ask
ARCHOS for the Planliste in the chat too („Welche Grundrisse liegen vor?“).

In the list view, folder rows carry the same state in short form: „2
fehlgeschlagen“, „3 werden gelesen“, or „Alles gelesen“ when everything ARCHOS is
meant to read is ready. A folder with nothing ARCHOS reads shows no state. In
the card view a folder tile shows only the coloured dot (green read, blue being
read, red failed, amber held back); hover it for the words.

### The file card grid

Files render as cards in a responsive grid. Each card shows:

- a **content-aware skeleton thumbnail** — the sketch is picked from the document's ingestion tags (or, absent tags, filename heuristics / content type): floor plan (Grundriss), section/elevation (Schnitt/Ansicht), site plan (Lageplan), official notice (Bescheid), photo, or a generic document
- the file name and, when ingestion generated one, a one-line **AI description**
- a tinted **extension chip** (PDF, DOCX, …), the file size and a relative upload time
- an **ingestion status badge** only while the document is not yet citable (Wartet / Wird gelesen / Durchsuchbar / Fehlgeschlagen / held back) — failed cards show the failure reason inline. A citable document carries no badge on its card; the list view's status column names every state, „Zitierbar“ included
- what is **still open on its pages**, when anything is: a small chip under the size and date that says how many Anmerkungen are open (from every Fassung), how many of those are yours, and how many of ARCHOS's proposals nobody has decided on yet, „2 offen · 1 für Sie · 12 Vorschläge“. A proposal is not counted as open until someone takes it over, as in Offene Punkte and the Protokoll. Pointing at it shows the whole sentence, „2 offene Anmerkungen, 1 für Sie und 12 Vorschläge von ARCHOS“. Pressing it opens the document. The list view shows the same beside the name

The last tile of the grid is a dashed **upload card** listing the actually accepted file types and the size limit; drag-and-drop anywhere on the workspace also works. A file dropped on another project page, such as Settings or Members, opens Files and is uploaded there; the chat, the research page and the intake keep their own drop targets.

Right-click a file, a folder, or the empty listing — the same operations as the ⋯ menu, laid out the way Finder and Explorer are: Open, Ask about this, Download, Rename, Move, Copy origin path, Delete on a file; Open, New folder inside, Rename, Move, Delete on a folder; New folder, Upload, View and Sort on empty canvas. The ⋯ stays, top-right on both file and folder tiles, so the menu is still there if you never right-click.

The **detail view** (the list toggle) is a dense sortable table for a corpus past what a card grid can hold. Beside the name it shows the plan's **Index**, its **Freigabe** and who is **Zuständig**, each as soon as one file of the folder has it; on a narrow list they stand under the name. On a phone the list is what a folder opens as, unless most of its files are photos; „Kacheln“ in the `⋯` switches back and is remembered. It is fully keyboard-navigable: one tab stop into the list, then arrows to walk it and Home/End to jump to either end — and the tab stop stays on the row you walked to, so tabbing away and back does not return you to the top. The next Tab goes to that row's `⋯`, and the one after it leaves the list. Enter opens the row.

A folder opens on its first hundred documents, and more load as you scroll to the end of the grid or list (a **Weitere laden** button does the same from the keyboard). A folder with thousands of documents, such as a large Bürobibliothek root, therefore opens right away instead of waiting for the whole shelf. The folder tiles, the count in the header and the folder brief are counted by the server for the whole shelf, so they stay right however little of a folder has loaded.

A **search field** in the header, which says where it searches („In der Projektablage suchen …“, „In der Bürobibliothek suchen …“), searches the file names and renames of the whole shelf: it narrows what is on screen as you type and asks the server a moment after you stop, so a document two folders down is found from anywhere. To search the contents (the AI description, tags, the text), press Enter: the hits replace the list on the page, no window opens. The search over everything stays behind the magnifier in the sidebar. Folders are the drill-down inside the listing itself (breadcrumb, tiles, `?folder=` in the URL); a search escapes the current folder and runs over everything.

Most filters and the sort order are answered by the server per folder. A few still need every document of the shelf in the browser and load them when you turn them on: the kind and tag (Kategorie) filters, the assignment filter, „Freigabe ausstehend", sorting by status, and in the folder brief the „Worum es hier geht" details and the lists its chips open. For a very large shelf these take a moment the first time.

Semantic results arrive in whichever view you are in. In the detail view the ranking is preserved rather than being re-sorted by upload date: **Relevance** is the column the list opens sorted by (and can be sorted the other way), and each row carries the passage that matched with its page number in place of the document's summary.

### Offene Punkte: what is open across the project

A Jour fixe goes through the project, not one sheet at a time. **Offene
Punkte** in the Ablage header (on a phone, in the header's ⋯) opens one page
with every open Anmerkung on the project's documents, grouped by document. Each
row says the number, what the mark says, its kind and page, who set it, who is
responsible, how many answers it has and its Frist. Pressing a row opens that
document with the mark's thread open beside it on its page; pressing a
document's name opens the document. Closing the document brings you back to
Offene Punkte with your filters, and the list shows what you closed there as
closed. A mark opened from the Postfach returns
to the Postfach the same way.

Two filters answer the meeting's questions:

- **Zuständig: Für Sie** keeps the marks you are responsible for.
- **Frist: Überfällig** keeps the marks whose Frist has passed; **Bald** those
  due today or in the next seven days.

**In den offenen Punkten suchen …**, at the start of the tool row, narrows the
list as you type to the marks whose text, document name or responsible person
holds every word you typed („berger brandschutz“). It searches the marks loaded
so far (a project with many opens on its first 50; **Weitere laden** under the
list brings more, and they are searched too), together with the filters. The
search stays in the page's address (`?q=`) as the filters do, so a reload or
the way back from a document keeps it. When nothing matches the page says
so („Kein offener Punkt passt zu „statik““) with **Suche leeren**; Escape in
the field clears it too. The Protokoll follows the filters, not the search. On
a phone there is no search on this page.

**Offene Punkte exportieren** downloads what the list shows, with the filters you
set, as one PDF, Word or Markdown file: each document under its own heading,
each mark written as the document's own export writes it. An export holds
at most 1000 marks; past that, narrow it with a filter.

**Im Projekt ablegen** in the same menu files that Protokoll in the project's
top folder, as „Offene Punkte – <Projekt> – <Datum>“, if you may upload files
there. Everyone in the project can read that folder, so it is not offered while
a listed point sits on a document not everyone may open (in a restricted
folder, or an upload still being checked): the menu says so. Narrow the list
with a filter that leaves those documents out, or download the Protokoll
instead.

You see the marks of the documents you can open: a file in a folder you may
not read, and an upload still held back from you, are left out here as they
are in the Ablage.

### When an upload is refused

Files are validated before anything leaves the browser: type, individual size, the batch's total size, and the same name twice in one selection. A name already there is no refusal: it becomes the next Fassung (below). A rejection names the reason in the language the interface is in — the validator itself is a pure module and keeps an English fallback for callers with no dictionary, but nothing user-facing renders it any more.

A partially rejected batch still uploads: the valid files go, and the panel says how many were skipped and why.

Your office's sensitive-data list can also hold files back, by name before they are sent or by content before any model reads them: see [Sensitive data, quarantine and folder access](sensitive-data-and-access.md).

### Supported File Types

The accepted file types are configured via `FILE_UPLOAD_ACCEPTED_TYPES` (default: `.pdf,.docx,.txt,.md,.csv,.xlsx,.pptx,.dxf`).

| Extension | MIME Type |
|-----------|-----------|
| `.pdf` | `application/pdf` |
| `.docx` | `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `.xlsx` | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` |
| `.pptx` | `application/vnd.openxmlformats-officedocument.presentationml.presentation` |
| `.txt` | `text/plain` |
| `.md` | `text/markdown` |
| `.html` | `text/html` |
| `.csv` | `text/csv` |
| `.json` | `application/json` |
| `.dxf` | stored as `application/dxf`, whatever the browser sends ([DXF files](#dxf-files-katasterauszüge-and-other-cad-drawings)) |

Spreadsheets index one chunk per worksheet (labelled by sheet name), so a citation points at the sheet. Word files and presentations are indexed from their PDF preview, page by page and with their pictures, so a citation points at the page or slide (see [Word, Excel and PowerPoint files](#word-excel-and-powerpoint-files)). Image uploads (`.png`, `.jpg`, `.jpeg`, `.webp`) are governed by the image-upload flag plus VLM availability, not by this list (see below). Building models (`.ifc`, `.ifczip`) and BCF files (`.bcfzip`, `.bcf`) come with the IFC models flag, not with this list; a BCF file is stored and never read as a document ([A BCF file in the project's files](bim-models.md#annotations-as-bcf)).

### File Size Limits

The maximum upload size applies to **each file**, not to a batch: a folder of fifty 80 MB drawings uploads into the Ablage under a 100 MB limit. It is your organization's own limit when ARCHOS has set one, otherwise the deployment default from `FILE_UPLOAD_MAX_SIZE_MB` (default: **100 MB**, decimal). The upload area shows the limit in force ("max. 100 MB per file"), and Organization → Storage lists it beside the storage quota. Only ARCHOS's platform staff can change it, between 1 MB and the largest request the deployment accepts. A file over the limit is refused with a message naming it. IFC models (`.ifc`, `.ifczip`) have their own, larger limit (`BIM_MAX_IFC_BYTES`, default 250 MB) that the organization limit does not change.

The total stored per organization is bounded separately by the storage quota.

Additional limits:
- **Chat-session attachments** also have a total: all files on one chat together may not exceed the deployment default (100 MB), or the organization's per-file limit when that is higher, so one admissible file always fits.
- **Chat-session attachments**: `FILE_UPLOAD_MAX_FILE_COUNT` (default: **10 files**) caps how many files one chat session can hold. A project's Ablage and the Bürobibliothek are **not** under this cap — they are bounded by the organization's storage quota.
- **The same name twice in one selection** is refused; a name the chat already holds replaces that file and counts once toward these limits
- **A question asked while an attachment is still being read waits for it.**
  The text of a file is searchable within a second or two of the upload. If
  you send a question before that, the turn holds for up to twenty seconds (the
  status line says so) and answers once the text is searchable. Drawings in it
  may still be being read then: ARCHOS knows that, and says so when the answer
  depends on what a drawing shows. A file that takes longer than the hold is
  named in the answer as still being processed, so the answer never silently
  omits it.

## Moving a file into a folder

Drag it onto the folder — a card, a row, or „Ablage“ or any folder in the
line above the title to move it up. The folder lights up as the target while you are over
it. Folders move the same way.

To reach a folder that is not on screen, hold the drag over a folder (or a
folder in the breadcrumb) for a moment: it opens, and you can go on down, or let
go anywhere in it. „Verschieben“ in the overflow menu does the same thing
without a drag.

Every move says where it went, with **Rückgängig** to put it back. When a move
cannot happen, ARCHOS says why: a folder you may only read (it turns red while
you hold something over it), a folder of the same name already there, or a
folder someone has just deleted. When the folder already holds a document of
that name, ARCHOS asks what happens: „Ersetzen“ makes the moved file the next
Fassung of the document already there, „Beide behalten“ moves it in under the
next free name, „Überspringen“ leaves it where it is.

Dragging a file inside ARCHOS never starts an upload: a drag carrying files from
your desktop and a drag carrying a document already here are different things to
the browser, and only the first raises the upload overlay.

Files from your desktop go where you drop them, too: onto a folder card or row
to upload into that folder, onto „Ablage“ or a folder in the line above the title to
upload there, anywhere else in the file area to upload into the folder you are
looking at. The overlay names the folder before you let go.

A folder you may only read takes nothing: a file in it cannot be dragged out,
and the overlay says „Nur lesen“ in red instead of offering a drop that the
server would refuse. A second drop while an upload is still running waits its
turn, and ARCHOS says that it will follow, rather than dropping it.

## Names are unique within a folder

A folder holds each name once, the way the Finder and Explorer do: `Plan.pdf`
and `plan.pdf` are the same name, and so are the two ways a Mac and Windows
write `ä`. The same name in another folder is another document, with its own
Fassungen, tags, answers and citations: `Bestand/Grundriss EG.pdf` and
`Entwurf/Grundriss EG.pdf` are two documents, and ARCHOS keeps them apart.
The top level of the Ablage counts as a folder of its own. A document ARCHOS
filed holds the name it shows, like a file you uploaded.

When a file comes into a folder that already holds its name, by an upload or a
move, ARCHOS asks, per file:

- **„Ersetzen“**: the file becomes the next Fassung of the document already
  there. The earlier Fassung stays readable, and the document keeps its name,
  citations and assignments.
- **„Beide behalten“**: the file comes in beside it under the next free name,
  `Plan 2.pdf` (or `Plan 3.pdf` when `Plan 2.pdf` is taken).
- **„Überspringen“**: nothing is uploaded or moved.

For several files at once, **„Für alle anwenden“** takes one choice for all of
them. The list shows every file with its whole path, wraps long names instead
of cutting them, and **„Kopieren“** copies all the paths, one per line. A file
restored from the Papierkorb into a folder that now holds its name comes back
beside it under the next free name. Renaming a document to a name its folder
already holds is refused in the rename field: „In diesem Ordner heißt schon ein
Dokument „…“. Wählen Sie einen anderen Namen.“ ARCHOS meets the same rule: when
it proposes a move or a rename onto a name the folder holds, it asks you rather
than replacing anything.

## Sorting the root folder into folders

**Alle Dateien in Ordner einsortieren…** (the file area's menu, under
„Erweitert“) asks ARCHOS to propose a folder for every file lying in the root
folder of a project or of the Bürobibliothek. It is offered to people who manage the
files and may write at the root. ARCHOS first matches each file to an existing
folder, then proposes new folders for the rest; you need at least one folder
before it can start. Files ARCHOS has not read yet stay out. Nothing moves until
you accept the proposal, and **Rückgängig** puts moved files back. The run is
the server's: you can close the dialog and keep working, and ARCHOS tells you in
the inbox when the proposal is ready to review
([ADR-0121](../adr/0121-bulk-work-is-owned-by-the-server.md)).

## Uploading a whole folder

A büro onboarding a project moves a directory tree, not a hand-picked list. Two
ways to give ARCHOS one:

- **„Ordner hochladen“**, beside the upload button in a project's Ablage.
- **Dragging the folder** onto the file area. A dropped folder used to do
  nothing at all — the browser reports directories through a different API than
  loose files, and the old handler read only the loose ones — so the overlay
  appeared, the finger let go, and nothing happened.

Everything under the folder is uploaded, at any depth. What ARCHOS will not read
is refused per file, in the usual upload report; the folder as a whole is never
rejected for containing one file of the wrong kind. The same holds for a folder
ARCHOS cannot create: more than 12 levels deep, named `con`, `prn`, `aux` or
`nul`, or with a name over 120 characters. The files under it are skipped, and
the upload dialog says how many and why before you confirm.

**The original path is recorded, and shown.** A file that arrives this way keeps
where it came from — `Wohnbau Nord/03_Einreichung/Grundrisse/EG.pdf` — visible
under „Herkunft“ in the file's detail panel and copyable with a click. That is
deliberately not the same thing as the folder you file it into here: ARCHOS's
folders are yours to rename and rearrange, while the origin is a fact about the
file and is never rewritten. The point of it is that you can go back and work on
the ORIGINAL on the office server, instead of downloading a copy that diverges
from the moment you save it.

**Every file of the tree arrives.** A name that repeats in different folders of
the upload is a document in each of them, so a project folder from the office
server with hundreds of repeated names (`Bestand/…` and `Entwurf/…`) arrives
whole. A file whose name its target folder already holds is asked about in one
block, „3 Namen sind in ihren Ordnern schon vergeben“, with „Ersetzen“
preselected and „Beide behalten“ and „Überspringen“ beside it; two files of the
upload whose names meet in one folder (`Plan.pdf` and `plan.pdf`) come in under
the next free name unless you skip one. A file identical to the document
already there is skipped as unchanged.

Very large drops are bounded (files, depth, and a time limit). When a bound is
reached you are told the upload is incomplete rather than left with a silently
partial one — a bulk upload that quietly took the first half is worse than one
that refuses, because the missing files look exactly like files nobody chose.

Project and Bürobibliothek uploads are bounded by the organization's **storage
quota** and by the **per-file** size limit. The batch total-size limit applies
only to chat-session attachments: it exists for a conversation, which has no
quota behind it.

### Files that continue a document: „Neue Fassungen“

Offices name every state with its index and date and never overwrite one
(`EG_Grundriss_Index_B_2026-07-02.pdf`, then `…_Index_C_2026-08-14.pdf`). When a
dropped file's name continues a document that is already in the same shelf and
is newer than it, the upload dialog opens even though no file has that name, and
asks whether to file it as the **new Fassung** of that document. The older file
stays readable; ARCHOS answers from the new one, notes what changed, and the
document's preview shows the history. An unticked file still uploads, as a
document of its own, and a link can be undone later („Verknüpfung lösen“).

- **One block for every new Fassung under another name.** A file that
  continues a document under another name is asked in one block, „39 neue
  Fassungen“, saying why ARCHOS thinks so: „Namensreihe“ (index or date in the
  name). A file of the same name in the same folder is not in this block: it is
  in the block of names the folder already holds, with „Ersetzen“ preselected
  (see [Names are unique within a folder](#names-are-unique-within-a-folder)).
- **One decision for a whole export.** An ArchiCAD publisher export of forty
  files is one list under one box that stays in sight while you scroll, with a
  count: „Alle 34 als neue Fassung“, „33 von 34 als neue Fassung“. The rows are
  grouped by folder and show the file name first, cut in the middle so its index
  and date stay readable, then „→ Fassung von … · Index B“. Untick the master or
  a single row (a tap anywhere on the row) to override. Only matches with exactly
  one current document that the file is newer than, and that no other file in
  the same drop competes for, are ticked for you. The upload button says what it
  will do: „38 Dateien hochladen, 34 davon als neue Fassung“.
- **„… brauchen Ihre Auswahl“.** If several current documents could be meant,
  or the file is not newer than the one there, the file is listed apart. Nothing
  is ticked or preselected; choosing a document in its field ticks it.
- **One file.** A single dropped file that continues a document gets the
  question on its own, „Neue Fassung von „…“?“, with two buttons: „Als neue
  Fassung ablegen“ and „Als eigenes Dokument hochladen“.
- **Unchanged re-exports** (same name, same content) stay „unverändert, wird
  übersprungen“ and never get a proposal. The exception is a file ARCHOS could
  not read, or never read: uploading the same bytes again retries it.

The tick travels with the upload: ARCHOS files the link as soon as the new file
has been read, compares the two and tells the people who follow the document, as
a link set by hand does. If the link cannot be filed yet, ARCHOS waits and tries
again; if it still does not go through, or nothing is filed an hour after the
upload, the plan asks on its top line, „Als neue Fassung von „…“ abgelegt, aber
noch nicht verknüpft. Verknüpfen?“, and „Ja“ links it. If the older document can
no longer be linked (it was deleted, archived or moved to another collection in
the meantime, or the document service refuses the pair because the link would
loop, say), the file is simply uploaded, and after reading ARCHOS
may suggest another link, as for any upload. You need write access to the older document (a
folder you can only read is not offered as a target).

## Uploading a ZIP

A `.zip` can be dropped on the file area, or picked with the upload button, in a
project's Ablage and in the Bürobibliothek alike. ARCHOS treats it as the
folder it contains: the ZIP is unpacked in your browser and then goes through
exactly what a dropped folder goes through — the „Wollen Sie aktualisieren?“
plan, the folders it names created in one step, a file that is already here
offered as its next Fassung, an unchanged one left alone.

- **Where the files land.** If the ZIP has one top-level folder (what „Komprimieren“
  makes), that folder is recreated where you are standing. If it holds loose
  files, they go into a folder named after the ZIP.
- **What is left out without a word:** the files macOS and Office put inside
  archives (`__MACOSX`, `.DS_Store`, `~$…`, `Thumbs.db`). Nobody meant to upload
  them.
- **What is refused, with a message:** a ZIP that cannot be read (damaged, or
  protected by a password), an empty one, one with more than 2,000 files, or one
  that unpacks to more than 1 GB. The whole ZIP is refused, never its first
  half — the missing files would look exactly like files nobody chose. Other ZIPs
  dropped with it are unaffected.
- **Types ARCHOS does not read** inside a ZIP are refused per file in the usual
  upload report, like any other file. A ZIP inside a ZIP is not unpacked.
- **An `.ifczip` is not a ZIP of documents.** It is a building model and is
  uploaded as one, as before.
- **Only the browser unpacks.** A ZIP that reaches ARCHOS any other way (a mail
  attachment in an Outlook import, an agent's upload) is refused as a type
  ARCHOS does not read; unpack it and upload its content.

## Uploading an Outlook archive

Where your organisation has the Outlook import, a `.pst` or `.ost` file you
upload to a project's Ablage (with „Hochladen“ › „Outlook-Archiv importieren …“, with
„Dateien auswählen“, or dropped on the page) is not stored as one file: ARCHOS imports it, each e-mail's text into the project's
E-Mail-Verläufe and its attachments into folders under „E-Mail-Import“. The
import window opens and shows the send; other files you picked with it upload as
usual. Where no import is offered (the project setup, Meine Ablage, an organisation
without it) a message names the archive, and the other files upload. While an import runs, a line above the files says so; „Ansehen“ reopens
the window. If a send broke off, upload the same file again and it carries on.

File names in ZIPs made by very old Windows versions, which did not mark their
names as UTF-8, can show garbled umlauts; renaming the folder in ARCHOS fixes it.

**Re-uploading a file that is already there makes it the next Fassung.** Dropping a corrected
document under the same name into the folder that holds it, in a project, the Bürobibliothek or
Meine Ablage, and choosing „Ersetzen“ (preselected when a folder upload asks), or into the same
chat, where a name is replaced without asking (a chat has no folders), points the existing
document at the new bytes and re-indexes it: the document
keeps its identity, so citations, chat subjects and folder placement all
survive, and the organization is charged for one copy rather than two. The
previous Fassung's thumbnail and parsed model are discarded with it, so nothing
rendered from the old bytes is shown as if it were the new ones. The old
passages are removed only once the new file has been indexed: if it cannot be
(a password-protected PDF, a file with no readable text), the upload is marked
as failed and search keeps finding the previous Fassung until a working file
replaces it, while the download already returns the new file. The preview says
so under the failure reason, for a document with more than one Fassung. A file
that fails partway through indexing leaves none of its passages behind, and two
people re-uploading one name into one folder at once end with the Fassung indexed
last. The database enforces one live document per name and folder, so two uploads
racing each other cannot create the duplicate either. The same name in another
folder is another document, and uploading it there changes nothing here.

The replacement rule is enforced on the server; the browser refuses only the same
name twice in one selection, which could otherwise not say which of the two is
the newer Fassung.

---

## Upload Progress

When you select files, the UI shows each file's status in real time:

1. **Wird gesendet** (sending) — the bytes go to the server (POST to `/api/documents/upload`)
2. **Wartet** (waiting) — the file service has the file in its queue; or it waits for a service it needs, and the line under the row says which and when it tries again („Lesedienst ausgelastet · Neuer Versuch um 09:15“)
3. **Wird gelesen** (reading) — the file service reads it
4. **Durchsuchbar** (searchable) — its text is in the index and search finds it, while the drawings are still being read; the line under the row says so and **Öffnen** opens it. The row keeps following it until the reading settles
5. **Zitierbar** (citable) — reading finished; ARCHOS can quote it
6. **Fehlgeschlagen** (failed) — the reading failed; the row says why in a sentence („Diese Datei ist mit einem Passwort geschützt …“), and offers to read it again only when that can help

The upload answers the document's real state at once: a file ARCHOS had read before is citable straight away, and one the service refused or the screening held shows that instead of a reading that never comes. After that the `UploadOrchestrator` follows each row by its document id (`/api/documents/{id}/status`) until it settles: at once when the shelf's live channel says a read settled, and once a minute otherwise.

On **page refresh**, the tray of a chat session resumes from the session's documents; on a shelf, the listing shows each document's state.

**„Alle abbrechen“** stops every file that has not arrived yet, the ones still waiting for their turn included; the × on a row does the same for that file. What had arrived before stays, and a cancelled file is not counted as uploaded.

A batch in which **everything succeeded** retires its panel a few seconds after it settles — success gets confirmed and then out of the way. A batch containing anything failed or canceled never retires on its own, because those rows carry an action. The countdown **holds** while the pointer is over the panel or keyboard focus is inside it, and starts again when you leave: an unattended panel gets out of the way, one being read does not.

---

## Document Processing Lifecycle

```
User uploads file
       │
       ▼
   ┌──────────┐
   │ uploaded  │  File stored in the file service, DB row inserted
   └─────┬────┘
         │ The web app declares the document to the file service
         ▼
   ┌──────────┐
   │ pending   │  The service has it queued
   └─────┬────┘
         │ The service reads the file
         ▼
   ┌──────────┐
   │processing │  Text read, screened, embedded, written to the search index
   └─────┬────┘
         │
    ┌────┴────┐
    ▼         ▼
┌────────┐ ┌────────┐
│completed│ │ failed │
└────────┘ └────────┘
```

### Step-by-step

1. **Upload** — `FileUploadZone` captures the file, the `useFileUpload` hook validates it against configured limits, then POSTs it as `multipart/form-data` to `/api/documents/upload` with `projectId` and `file`.
2. **BFF upload route** — The Next.js API route stores the file in the file service (`apps/files`), inserts a `documents` row (status: `uploaded`) with the file's id, and declares the document to the service.
3. **Reading** — The file service reads the file by its kind, screens the text against the office's policy, embeds the passages and writes them to the search index.
4. **State** — The service tells the web app each change of state (`POST /api/internal/files/changed`), and the row's status follows: `pending`, `processing`, then `completed`, `failed` or `quarantined`.
5. **Status in the browser** — The `UploadOrchestrator`, document lists and the open preview read `/api/documents/{id}/status`, which returns the status together with the summary, page count, passage count, content types and tags. Details: [Document ingestion, step 5](../technical-reference/document-ingestion.md#step-5-the-state-comes-back).
6. **Searchable** — Once `status = 'completed'`, the document's chunks are queryable via the knowledge search function.

---

## The "Read by ARCHOS" Panel

The document's **Details** (the word „Details“ in its head) lead with a **Read by
ARCHOS** panel showing what ingestion extracted from the document (the compact
peek of a cited source leaves it out):

- the one-sentence **AI summary** that grounds the agent's answers
- key-value rows from real metadata only: detected **document type** (first
  document-type tag), **project** and the **updated** timestamp
- **„ARCHOS hält es für“**: the document type and disciplines ARCHOS assigned
  when it read the file, or „ARCHOS hat keine Dokumentart erkannt.“ when it found
  no type. You do not enter tags. ARCHOS assigns them on every upload, so there
  is nothing to fill in.
- **„Korrigieren“** opens the tag editor. Add or remove types and disciplines
  from the controlled vocabulary (document types and OIB disciplines). Free-form
  labels are refused, and each change saves at once. A document with no type
  shows „Zuordnen“ instead.
- **Your correction stays.** A correction is stored as yours. Reading the file
  again („Erneut lesen“) keeps it, and so does a backfill of tags. The editor says
  so: „Ihre Zuordnung bleibt, auch wenn ARCHOS die Datei neu liest.“
- **Photographs** that ARCHOS recognizes as photos are tagged „Foto“, beside
  whatever else they show: a photo of a floor plan is „Foto“ and „Grundriss“. Phone photos taken in portrait are shown upright.
- **Themen** are ARCHOS's own keywords for a document, such as „Attika“ or
  „Holzrahmenbau“, beside the fixed document types and disciplines. ARCHOS adds
  one only when it is confident and no fixed tag says the same, at most six per
  document, and it reuses the spelling the project already uses. You can add or
  remove topics with „Korrigieren“. Like a tag correction, your topics stay when
  the file is read again. The file list's search and tag filter find topics too.
- **When and where a photo was taken.** For a photo with camera data (EXIF),
  the panel shows the day and time it was taken and the camera. If the photo
  records a position, it also shows a „Standort“ link to the map. ARCHOS uses the
  date and the camera to describe the photo, but never sends the position to a
  model. Only people who may open the file see it.
- **Fassungen.** What a document has been and where it stands now is one
  section under ARCHOS's reading, „Fassungen und Freigabe“. See
  [Fassungen und Freigabe](#fassungen-und-freigabe) below.
- **What the tags do.** They do not decide which documents answers draw on;
  answers are found from the text of a document. The tags are used in three
  places: the tag filter and the search field of the file list, the folder brief
  (see above), and the file list ARCHOS works from for each question, where each
  file name is followed by its tags.

With the flag off, the preview pane shows only the ungated status/type/size
rows, the raw preview, and download — unchanged behavior.

## Fassungen und Freigabe

A document goes through states: a drawing gets an index, a report is revised, a
file is re-exported. ARCHOS shows all of it in **one section** of the file's
preview, „Fassungen und Freigabe“, directly under what ARCHOS made of the
document. Every document's Details have it, a single upload too („Fassung 1“).
It answers three questions: which Fassung is this, is it the one answers come
from, and what happened before.

### The header: where the document stands

The header is always visible, also when the section is shut. It is about the
**newest** Fassung of the document:

- **Which Fassung, and its state:** „Fassung 2 · In Prüfung“. The state word is
  one of Entwurf, In Prüfung, Änderungen angefordert, Freigegeben,
  Veröffentlicht, Ersetzt, Abgelehnt or Stillgelegt. A file you uploaded has no
  state word: nobody approved it, you put it there.
- **The four steps, named:** Entwurf, In Prüfung, Freigegeben, Veröffentlicht,
  with the step the Fassung has reached set darker. Approving fills the track to
  the end: it publishes the Fassung in the same step. A file you uploaded has no
  track, and neither has a Fassung a newer one replaced.
- **The next step, with a person:** „Nächster Schritt: Freigabe durch Sabine
  Gruber“ (whoever the round was sent to), „Nächster Schritt: Ihre Freigabe“ when
  it is you, „Überarbeitung durch Anna Berger“ when changes were requested. A
  person ARCHOS cannot name reads as „ein Teammitglied“, never as a raw id.
- **Which Fassung ARCHOS answers from**, in one sentence:

  | Situation | What the header says |
  |---|---|
  | The newest is published, or is a file you uploaded, and ARCHOS has read it | ARCHOS antwortet aus dieser Fassung. |
  | The newest waits, an older one is published | ARCHOS antwortet weiter aus Fassung 1. |
  | You uploaded a new Fassung and ARCHOS is still reading it, or could not read it | ARCHOS antwortet weiter aus Fassung 1. |
  | The newest waits, nothing published yet | ARCHOS antwortet erst daraus, wenn sie freigegeben ist. |
  | Your first upload is still being read | ARCHOS antwortet daraus, sobald sie gelesen ist. |
  | The newest was refused, or could not be read, and nothing stands behind it | ARCHOS antwortet nicht daraus. |
  | You opened an older document a newer one replaced | ARCHOS antwortet aus der neueren Fassung 2; diese bleibt lesbar, auch für Vergleiche. |
  | Stillgelegt | Stillgelegt. Nicht mehr in der Dateiliste, ARCHOS zitiert sie nicht mehr. |

  Only a **published** Fassung is read into the knowledge base, so a draft or a
  round in review never replaces the Fassung answers come from. When you upload
  a new Fassung of a file, the previous one keeps answering until the new one
  has been read, and goes on answering if the reading fails; „aktuell“ stays on
  it until then. A document ARCHOS wrote has no such overlap: publishing removes
  the previous Fassung from the knowledge base first.

When a decision is yours, **Freigeben** and **Änderungen anfordern** sit under
the header; **ARCHOS überarbeiten lassen** and **Ablehnen** are behind the ⋯
beside them. The section opens itself when something is asked of you: a decision
is yours to take, ARCHOS has a suggestion to answer, or the file is an older
Fassung. Once you close it, it stays closed.

When Anmerkungen are still open on the document, **Freigeben** says so before
you sign, and ARCHOS's proposals nobody took over apart from them: „2 offene
Anmerkungen und 12 Vorschläge von ARCHOS – trotzdem freigeben?“, with **Auf der
Seite zeigen** beside it, which opens the first of them on its page. If the Anmerkungen are still loading, or
could not be read, it says that instead, so silence always means nothing is
open. It does not stop you: whether an open point stands in the way of a
release is yours to decide.

### The timeline

Open it and there is **one list, newest first, numbered „Fassung 3“, „Fassung
2“, „Fassung 1“**. It merges two kinds of history:

- **Uploads under the same name.** Uploading a corrected file into the folder
  that holds its name, with „Ersetzen“, makes it the next Fassung; the earlier
  one stays readable.
  Only Fassungen that were published can be opened as files; a draft opens as
  text.
- **Older documents under other names.** Offices name every state with its index
  and date (`…_Index_B_2026-07-02.pdf`), so these are separate files. Once
  linked, they are numbered in the same list, with their file name under the
  number. When you open an older document, the newer one is the first row.

A row carries its index („Index C“) or date as a tag, and **aktuell** only on
the Fassung ARCHOS answers from. Each fact appears once: who did what and when
on one line („Hochgeladen von Anna Berger · 14.08.2026“), what changed in it (a
summary by ARCHOS, read from both Fassungen; check dimensions and values in the
document itself), and the reviewer's words. Each row has one visible action,
**Öffnen**; the rest is behind its ⋯: **Herunterladen**, **Text mit Fassung 2
vergleichen** (what changed line by line), **Vergleichen** (beside the current
Fassung: side by side, overlaid or swiped) and **Verknüpfung lösen** (for people
who may edit the folder; only for the document this one replaces directly).

**Vergleichen** opens both Fassungen at once, in the view that shows the drawing
largest for its format: a landscape plan on a wide screen opens **Überlagert**,
a portrait sheet **Nebeneinander**, and on a phone the two sheets stand one
above the other. Once you choose a view yourself, the comparison opens in it
from then on. The list beside them can be folded away with the button at its
top or the key **L**; the numbered markers stay on the plan, a slim strip with
the count opens the list again, and the comparison remembers whether you
folded it. The list starts with the changes that matter, numbered as on
the sheet; title-block changes and the like sit under „Vermutlich keine
Planänderung“. Open marks of the older Fassung follow the changes. When ARCHOS
shows a comparison in the chat, the card names the plan and the page, lists the
changes that matter first and counts the minor ones in one line; a click on the
card opens the same comparison at that page.

Above the timeline, **ARCHOS's suggestion.** When ARCHOS thinks a document is a
newer Fassung of another, it asks „Ist das eine neuere Fassung von …?“ and says
why: the drawing number and index in the title block (Plankopf), the index and
date in the names, or what it read in both documents. This works when the names
differ. „Ja, neuere Fassung“ links them, „Nein“ is remembered. Anyone who may
edit the folder can answer. The section does not open itself for the
suggestion where the plan asks the same question over the drawing.

People assigned to the older document, and whoever uploaded it, get a note in the
inbox when a newer Fassung is linked or uploaded over it, if they
may open the newer one (see „The inbox“ in the chat guide).

### ARCHOS adds nothing unasked

ARCHOS writes nothing on a document unless someone asked. A new Fassung or a
new upload is not checked by the agent on its own; what changed between two
Fassungen is shown as the change list, which is measured from the drawings, and
**Vergleichen** compares two Fassungen when you ask. Proposed marks ARCHOS left
on documents earlier stay where they are, to take over or dismiss.

### Anmerkungen from an earlier Fassung, and the Protokoll

Under the Anmerkungen in **Details** of the current Fassung stands what is
still open from before: „Offen aus früheren Fassungen“ for marks set on an earlier upload
under the same name, and „Aus Fassung „…““ for marks of the document this one
replaces. Each can be carried on to the current Fassung, one by one or all at
once.

**ARCHOS prüfen lassen, was behoben ist** sits under both. ARCHOS reads those
marks, looks at the same place in the current Fassung, and answers in each
mark's thread: „In Fassung 3 behoben: …“ or „Weiterhin offen: …“, with what it
saw. It only answers; it never closes a mark. You decide: **Erledigt** in the
mark's thread, or, for a mark of the replaced document, **Erledigen** on its row,
where ARCHOS's answer is shown too. ARCHOS checks only when you ask, never on its
own when a new Fassung arrives. The question and ARCHOS's summary stay in your
conversation about the document (**Gespräch** in the header).

**Anmerkungen exportieren** under the Anmerkungen in **Details** downloads them
as PDF, Word or Markdown. **Im Projekt ablegen** in the same menu, there when you may add
files to the document's folder, files it as a document of the project instead, with the choices you made (open only, or resolved ones
too), named „Anmerkungen – Grundriss EG – 2026-10-18.pdf“ and put in the folder of
the document it is about, so it is as restricted as that document. The notice
that says so has **Öffnen**. Filing it again on the same day makes a new Fassung
of that Protokoll rather than a second file. A Protokoll too long for a PDF is
filed as Word.

### Revisions in the drawing view

The header of a drawing names the revision you are looking at: **Revision 4 ▾**.
It opens **Revisions**, newest first. Each row says when that revision was issued
(the date its title block prints, else the day it was uploaded) and the code its
title block carries, who uploaded it, its review („review until 22 Dec“, „review
closed 20 Nov“ or „no review“) and what it brought: the note it was uploaded
with, the changes found in it and the corrections marked done while it was
current („8 changes · 4 corrections done“); the oldest says „First issue“. A
check marks the revision on screen. Pointing at an older row offers **Show
changes since Revision N**; **Upload new revision** at the bottom picks a file
that lands as the next revision of this drawing, whatever its name.

**An older revision opens read-only.** A bar at the top says so („You are
viewing Revision 2, issued 6 Nov. Current is Revision 4.“) with **Go to
Revision 4**. Annotate is off („Annotate only on the current revision“), and so
is asking: **Fragen** at a frame and in the bar says „Asking works on the current
revision“, because ARCHOS reads the current one; with **Fragen** in hand, the
plan goes back to selecting. Measuring still works. The list shows the review of that time and nothing to act
on: the items raised on that revision, and those still open from before, as
they stood once the next revision had dealt with them. A closed one shows a
check and says in which revision it closed („No. 1 · closed in Revision 3“).
Under them, everyone who was in that review and what each answered.

**An older file waits for a yes.** When the file you upload as the next revision
prints an older title block than the current one, a lower code or, with the
same code, an earlier date, nothing is stored yet: „This file’s title block reads
B, issued 6 Nov: older than Revision 3 (C, 27 Nov).“ **Upload anyway** stores
it, **Cancel** keeps the drawing as it is. When either title block cannot be
read, there is no warning.

**The receipt.** Right after the upload the top of the drawing says „Revision 4
uploaded · 15 Dec. Review runs until 22 Dec.“, or without an open review only
„Revision 4 uploaded · 15 Dec.“ The same file again says so and stores nothing.

How it works underneath: [Revisions in the drawing review](../architecture/revisions.md#revisions-in-the-drawing-review).

### The approval process

For a file you uploaded there is none: your upload is published the moment it
lands, because you put it there. Approval matters for reports ARCHOS wrote and
for Fassungen that need a second pair of eyes. The steps are in
[Fassungen und Freigabe](agent-authored-reports.md#fassungen-und-freigabe): the
buttons sit under the header, which is about the Fassung they decide.

Where there are no review rights (the Bürobibliothek, a citation preview) the
same section shows the timeline and the suggestion, without decision buttons.

How it works underneath, from upload to answer:
[Fassungen](../architecture/revisions.md). Why a link and not a merge:
[ADR-0099](../adr/0099-fassungen-across-file-names-are-a-confirmed-link-not-a-merge.md).

---

## Viewing and Downloading Documents

### The open document

Every document opens in one view, whether it fills the page or stands beside a
conversation; only its width differs. The head holds the way back („← Ablage“,
or „← Chat“ when you came from one), the name, ‹ and › to the previous and next
file of the list you opened it from, **ARCHOS fragen**, **Details**,
the `⋯` menu (Herunterladen, In neuem Tab öffnen, Link kopieren, Umbenennen,
Löschen, and „Anmerkungen exportieren“ once it has Anmerkungen) and ×. Beside a
conversation ⋯ carries the same, „In neuem Tab öffnen“ above all. When the view
is narrow the name gives way first and ends in „…“; the controls stay inside,
Details becomes its icon, the people in the document fold to one face and +n,
and a closed project keeps its icon.
The keys ← and → do the same as ‹ and ›. In a document of several pages they turn
the pages first and go on to the next file from the last one. A drawing zoomed
wider than the view keeps them for scrolling.
A file of a project, of the Bürobibliothek, of the Grundlagen and of Meine Ablage
opens in this same view, and **ARCHOS fragen** is in its head on each of them.
Outside a project it starts a new chat under „Persönlich“ about that file, the
file beside it: that chat reads the Bürobibliothek and your own Meine Ablage,
and is listed among your personal chats. A file the content check held back
offers no **ARCHOS fragen**, nor does a project file for someone who may not
chat in that project.
A document stays open while you move between the pages of the project (or of
Persönlich) it was opened in, and closes when you go to another project's
pages; the next project's chat never opens it on its own, nor asks about it.
Under it is the document itself. A line above the document
speaks only when ARCHOS cannot quote it yet: while it is read, when reading
failed and when the content check held it back, the last two with „Details“ to
see why.

**Details** are closed when a document opens, at every width, and closed again
for the next one. On a wide view they stand beside the document; on a narrow one
they rise from the bottom over it. Escape or × closes them: at once while they
cover the document or hold the focus, and beside the document once the tool
has stepped back.

**Anmerkungen and measuring happen on the document itself.** There is no second
screen for them. The pins of a document's Anmerkungen stand on its pages; press
one and its thread opens beside it (on a narrow view, from the bottom of the
document, never over the conversation, and Details close for it; Details
opened over it hide it, with what you were writing, until they close or you
press its pin again). Opened from
the keyboard, the thread takes the focus; closed, the focus goes back to the
pin. A narrow column at the right edge of the
document carries the tools you may use there: **Messen** on a drawing,
**Anmerkung** where you may set marks, and on a tablet **Fragen**. Each is a
square glyph; rest the mouse on it for its name. The bar under it keeps the
pages and the zoom. While a tool is in hand, its next step in a few words follows the mouse, with
Esc beside it („Ersten Punkt anklicken“); on a tablet it stands once above the
bar. A right-click offers what fits where you clicked and what you hold: on
the page annotate, measure or ask there; on a pin its thread, holder, date and
delete; with Messen in hand finish, close the area, take a point back or stop;
around the pages „Einpassen“; on selected text „Kopieren“, „Anmerkung“ and
„Fragen“. Each ends with „Datei ›“, the file's own entries from ⋯, except
while a measurement is running, when the menu holds only its steps. **Anmerkung** takes a pin in hand: press where it goes and write, or
drag a frame around a detail; the „?“ beside it shows both (while a tool is in
hand, the key `?` opens its help rather than the list of shortcuts). The
draft is one field: the first @ names who has it next, the line under it says
so („Sie → Anna Berger · einarbeiten“; with no @, you keep it: „Sie · einarbeiten“), and **Setzen** sets
it. Where your office measures, **Messen** stands above it on a computer and a
tablet, for everyone who may open the document, since it keeps nothing: on a
PDF, on a photo or another picture (JPG, PNG, WebP), on a Word, Excel or
PowerPoint file and on a DXF drawing, each measured on the pages the preview
shows. Where the page does not confirm its own scale, as on a picture, a scan,
an office file or a DXF, set the scale once at a length you know under „Maßstab
prüfen“ (on a DXF, the scale bar in its frame), then Messen gives lengths and
areas. On Meine Ablage you set
Anmerkungen, measure and frame a place to ask as anywhere else, and
ARCHOS answers an Anmerkung addressed to it there too. On a drawing, and on a file named as one
(Grundriss, Schnitt, Lageplan) whose pages have not been read, rooms are measured from
the „Räume“ section of **Details**: „Raum messen“ takes Messen in its room mode, and a click inside a
room gives its outline, area and perimeter. Escape puts back one thing at a
time: the step of a scale you are setting and then its panel, Details while
they cover the document or hold the focus, what you were writing, the points
you measured, the tool, the open thread, an open change and then the change list,
and last Details beside the document. **Details** list every open Anmerkung;
pressing one shows it on its page.
A link to an Anmerkung, from Offene Punkte, the Postfach or a colleague, opens
the document at that Anmerkung.

**Messen works the moment a drawing opens.** Each click adds a point to one
line, and the live length follows the pointer along the leg to it; from two
legs on, each leg shows its own length. Enter or a double click ends the line
(on a tablet, „Fertig“ at the value). A click back on the first point closes it
into an area (on a tablet, „Fläche schließen“), and while the pointer rests
there the value already shows the area. With a mouse, pressing and dragging
draws a rectangle and measures its area. The „?“ beside Messen (or the key `?`)
shows all of it at a glance. On a page without a scale Messen still
measures, on the sheet in millimetres („126 mm auf dem Blatt“); set the scale
under „Maßstab prüfen“ to get metres. The line and its
value stand until the next measurement starts, the value beside the line: „Als Anmerkung“ beside it
writes the value into an ordinary Anmerkung at that place, and ✕ drops it.
Nothing else keeps a measurement. A „≈“ before the value, and the one line
„Maßstab prüfen“ above the plan, say the scale is in doubt; the line shows the
page's scale and sets it from a length you know.

**The rooms of a drawing are read when its page opens.** Nothing needs pressing.
A PDF whose reading found no drawing is not read for rooms. Until a reading has
named what a PDF holds, its name or tag decides, so a PDF named as a plan is
read for rooms even if it holds only text. Rest the pointer on a room and its name and area stand in it. A click (on a
tablet or phone, a tap) opens the room's card and shows its corners; on a narrow
view the card rises from the bottom of the document, inside it. Whoever may edit
the document drags a corner to where the wall really is, or moves it with the
arrow keys and Enter: the area follows while the corner moves (under a finger,
above the loupe that shows the corner), everyone sees the
corrected room, and the card says who corrected it, with „Rückgängig“. When the
room's printed stamp disagrees with the area, the card says so in plain ink:
„Stempel 24,10 m² · weicht ab“. The card leads with the area, the room's name
under it. „Wie gemessen“ shows the range, the scale and where the outline came
from; while the scale is in doubt it offers „Maßstab prüfen“, which opens
the plan's own scale with Messen in hand. „Alle Räume“ on the card, and „Räume“ in Details,
open the table of every room read; from a card the table opens at that room's
row, in view and in focus. The count and the Summe cover every page read,
not only those listed (balconies and terraces apart, as Außenflächen, not in the
sum), and follow a correction at once. When the Summe leaves rooms out, because they
have no area or their page's scale changed since it was read, it says how many
it adds („Summe aus 12 Räumen“); a balcony does not count as one left out. When no room has an area there is no Summe, in the view or in the
Excel list, only „15 Räume ohne Fläche“. A page whose scale changed since it was
read keeps its rooms in the count but leaves their areas out of the Summe until
it is read again, which happens when it next comes into view. Rooms are read
from the page the plan shows once it has drawn its pages, so a link to a page
reads that page first. A page whose reading failed is read again a few minutes later
on its own while you look at it, and „Räume“ in Details names it with „Erneut
lesen“, which reads it at once. „Als Excel“ gives the room list, with the
same Summe and the same „ohne Fläche“. Details hold one „Räume“ section:
before any room is read, only „Raum messen“; then the count and Summe, „Alle Räume“
and „Raum messen“, which appears only where Messen is offered. A row shows its
room on the plan, a room without an outline at its label. Rooms answer only while no tool is in hand: with Messen or
Anmerkung taken, the pointer is the tool's. A „≈“ before a room's area says the
scale it was measured at is in doubt, which an area at a confirmed scale never is; „Maßstab prüfen“ above the plan then also says what the room
stamps fit, such as „Plankopf 1:100 · Raumstempel passen zu 1:101,3“; while it
names that scale, a card leaves out „weicht ab“ where that scale explains the
stamp, and keeps it where the stamp is off for another reason. „Maßstab festlegen“ there takes
Messen in hand, since setting the scale still takes a length you know. Opening a
room's card lays down a frame on offer. Escape lays the frame down first, then
the tool, then closes the room's card and gives the focus back to the row that
opened it.

**Ask about a place by framing it.** Drag a rectangle across the paper with
the mouse: „Fragen · Anmerkung“ appears at its edge, and Enter means Fragen.
A drag that starts on a word of a PDF selects the text instead, on a plan as
on any other PDF; hold Alt (⌥) to frame from a word.
**Anmerkung** drafts an Anmerkung at the frame. **Fragen** asks in a chat: beside
a conversation, in that conversation, where a chip above the field says
„Ausschnitt · Seite 1“ and the next question you type carries the place; on the
page, in your own conversation about this document, which opens beside the view
and is listed in the chat history under the document's name; outside a project,
in a new chat under „Persönlich“, as **ARCHOS fragen** starts one there. This
works on a photo or a picture as on a PDF. **ARCHOS fragen**
in the head opens that conversation without a frame, so the question is about
the whole document. A question carries its frame once: the next one is about
the document again, and × on the chip asks without it. Once sent, the frame
stays on the plan, dashed, with that answer's letters and on the Fassung you
drew it on, until Escape, a new frame on any plan or a new question. Escape lays a frame down. Each
Escape lays down one thing you can see, and never closes the document. Beside a
conversation it works from the chat field too: with the field empty, Escape
steps the plan back, but leaves an annotation you have started writing; with
text in it, Escape stays with the field. On a touch screen a finger drag moves the plan, so the bar also carries
**Fragen**: tap it (or **Anmerkung**), then draw the frame with a finger. With a
frame already standing, **Fragen** asks about that frame at once.

**A passage of a text.** In a Markdown, CSV or plain text file, select the
words you mean: **Anmerkung · Fragen** appears above them, as over a frame on a
plan. **Anmerkung** sets an Anmerkung on exactly those words. They stay
shaded, with the Anmerkung's numbered pin at their end, and a click on the
words or the pin opens its thread below them. It is an Anmerkung like any
other: it has a number, a Zuständige, a Frist, a thread, a row in the
Postfach and a line in the Protokoll, where „Textstelle“ and the quoted words
stand in place of the page. When a new Fassung moves the words, the Anmerkung
finds them again. When the words are gone, the Anmerkung is named under the
text as „Textstelle nicht mehr gefunden“ and still opens. **Fragen** asks the
way a frame does: beside a conversation, the chip above the field says
„Textstelle · „…““ and the next question carries the passage. On the page, it
opens your own conversation about the file. ARCHOS answers about exactly that
passage, and when it proposes an Anmerkung on a text, it quotes the words too.

**The bar under the plan** carries those words and, with a mouse or trackpad,
**−** and **+** to zoom out and in (on a touch screen you pinch instead). The
page turning joins them on a document of more than one page, and once you zoom,
the zoom („Einpassen 125 %“) stands between − and +: press it to fit the page
again. A pinch on a trackpad zooms as far as your fingers move, and Ctrl or ⌘
with the mouse wheel zooms at the pointer. **Im Dokument suchen** is in
⋯ (and on Ctrl+F or ⌘F while the plan has the focus). From 280 px up the bar fits
the view; on the narrowest view the words drop their icons.

**A source of an answer opens here too.** The chip of a project document, a
look's crop or a page place in a work list opens this view at the cited page,
with the passage or region marked: beside the conversation when one is open,
else in a window. A law text of the base knowledge still opens in its reader.

**The answer shows on the plan.** Beside the chat, the places an answer names
stand on the plan as letters A, B, C, in the plan's own ink, never a person's
colour. The answer's text and its look card draw each as the same circled letter. A letter in the answer and its letter on the plan point to each other:
click one and the other lights up, and the plan moves to the place; a letter
on another plan opens that plan, and a letter ARCHOS read on another Fassung
than the one on screen opens that Fassung in a window, at its place. An older
answer that does not say which Fassung it read shows its places only on the
Fassung that was current when it answered. On a plan beside the chat that shows
another Fassung, its letter tells you so in a short note and the plan keeps what
it showed; a closed plan opens on its current Fassung and shows the place only if
that is the one. A follow-up question keeps lettering the pages
looked at earlier in the conversation, and one asked after you took the
document's chip off the field still letters the plan open beside the chat; a
letter that stands on no page reads as plain text in the answer. A new answer brings the plan to the places it
names, zoomed to fit them, unless you opened the plan at a place of your own.
Only what the answer read on the Fassung on screen is drawn. When the answer
counts something („14 Türen“), each place it found is ringed, dashed where it
is to check. Beside the answer, **Als Anmerkung** opens a draft on the plan at
the first place the answer names, or else at the frame you asked about, its
text the answer's point and sources: edit it, then **Setzen**. When the answer
names no place, click the spot on the plan. If an older Fassung is open, the
draft opens on the current one. It stays with the office, and guests do not see
it, so it names no guest; an answer is set once per plan, after which the word names
its Anmerkung and opens it on the current Fassung. In a Jour fixe with guests
that Anmerkung stays hidden, since it is for the office only, and you are told
so. If you are writing another Anmerkung on that plan, or have changed the text
of another answer's draft, it stays: set or discard it first.

**What a new Fassung changed shows on the plan.** A chip at the plan's top left
names the sheet, its scale and its Index: „EG · M 1:100 · Index B“. On the
newest Fassung of a compared plan it adds how many changes it brought,
„3 Änderungen“ (the changes the list names and those it only counts), or
„wird verglichen …“ while the comparison runs. When no page could be laid on
the earlier one, or the comparison has not come after a few minutes, it says
„nicht verglichen“; the list then says why, page by page, and says „Keine
Änderung“ only when every page was compared. Pressing the chip opens the change
list, and pressing it again closes it and leaves the keyboard focus on the chip. On an older Fassung it says the newer one
exists, „Index A · Index B ist neuer“, and opens that one; when the newer one is
another document whose Index was not read, „Index A · neuere Fassung
vorhanden“. The Index is never shortened: on a narrow view the sheet and scale
make room for it. A plan opened again, after a reload or from an answer's
letter, shows the same chip as when it was first opened.

Each change stands on the plan as a soft patch over its place, with a small dark
label: the change in words („△ Tür 80 → 90 cm“) when the sheet is drawn large
enough, „△“ at sheet zoom, where pointing at one shows its words. A label never
covers another label, a pin or the middle of another change's patch, and
pressing a label opens the change it names. Where changes lie too close to label
apart (on a tablet, closer than a finger), one „△“ stands for them all; pressing
it lists each in words, and pressing one opens it. A change with no free place
beside it and no „△“ close by keeps only its patch, whose words show when you
point at it, and it stays in the list. A label keeps its place across a zoom
while that place stays free, and zooming in brings its words back. The patches are ink, and red only for a change to a
fire rating (Brandschutz). Pressing one opens it and draws, dashed and faint,
what stood there before. The marks show on the newest Fassung only, until the
next one arrives, and they take no click while a tool is in hand; a drag that
starts on one draws a frame as anywhere on the paper. A page where
more than 15 % of the sheet changed shows none: it says how much changed and that
it is too much to tell a change from a new drawing.

**The change list** („Index B · 3 Änderungen · verglichen mit Index A“) takes
the place of Details, from the chip or from the one row in Details that says the
same as the chip („△ Index B · 3 Änderungen“). It lists every change page by
page, each a „△“ and its words, named by the room nearest it („Bad: 2,30, war
1,20“). When ARCHOS named a change by rule, without its look at the two crops,
the list's foot says so once: „ohne ARCHOS-Auswertung“. Pressing one shows it on the plan and opens
its card under it: the place before and after, side by side („Vorher · Index A“,
„Nachher · Index B“), and the next step. When an open Anmerkung asked about that
place, the card names it („Bei Nr. 7 „Tür prüfen““) and offers „Nr. 7
erledigt“; ARCHOS never marks one done itself. „Fragen“, for whoever may chat in
the project, asks ARCHOS about the change: beside a chat it hands that chat the
change's place, as a frame would. „Anmerkung“, for whoever may annotate the
plan, starts one over the change; while another Anmerkung is being written it
stays greyed out and says „Erst die offene Anmerkung setzen oder verwerfen“. On a narrow view the list takes the one sheet
at the bottom: an open card lays down, a draft waits under the list, and Escape
closes the list first. A link to one of the change items earlier Fassungen
listed opens that change. A page that could
not be compared says why, and where two points on both Fassungen would help,
offers to set them. At the foot, the open Anmerkungen the new Fassung brought
along: „3 offene Anmerkungen aus Index A übernommen“, with „Rückgängig“ to take
them back to the Fassung they came from; the list then says how many it took
back. One whose place could not be checked on
the new sheet says so: „Nr. 4 · Ort nicht nachgeprüft“, or „Blatt entfallen ·
Ort nicht nachgeprüft“ when its sheet is gone.

**A plan that looks like a new Fassung of another asks once**, over the plan:
„Neue Fassung von „Grundriss EG Index A.pdf“?“ with „Ja“ and „Nein“. „Ja“
links them, and the chip says „wird verglichen …“ until the comparison is there;
„Nein“ is kept, and the pair is not asked again. An answer still being saved,
or one that could not be saved, stays with its own plan: the next plan you open
asks its own question. On a narrow view the question stands in the chip's place
until it is answered.

**A review round starts in ⋯.** Where your office has review rounds, ⋯ on the
current Fassung offers „Planlauf starten“, and „Einladen“ while a round runs:
both open the round with its people, its due date and its guest links. Where
your office meets over its drawings, a running round's ⋯ also offers „Jour fixe
starten“ and „Protokoll erstellen“. While the Jour fixe runs, its bar takes the
place of the tools over the plan (J and K step to the next and the previous
item), each Anmerkung's card records what was decided, and the header says who
is there.

**Beside a conversation** the document starts at 320 px; a drawing starts at
480 px, so there is room to measure, unless that would leave the conversation
narrower than 360 px. Drag the edge between 280 px and 960 px; the
width is kept for next time. ⤢ opens the document as a page, and closing that
page brings it back beside the conversation. On a phone there is no measuring:
everything else of a drawing stays.

The list view (`file-list-view.tsx`) shows each document with:

- **Filename** (truncated if long)
- **File size** (formatted as B/KB/MB)
- **Status badge** (`DocumentStatusBadge`: the document's state in words — Zitierbar, Wartet, Wird gelesen, Durchsuchbar, Fehlgeschlagen, Zurückgehalten, Abgelegt — with a glyph that tells them apart)
- **Error message** (if reading failed), as a sentence
- **Download** — asks `/api/documents/{id}/download` for a link the file service signs, and the browser downloads it

### Photos and pictures

A JPG, PNG or WebP opens like a one-page PDF: zoom in and move around in it
(the + and − in the bar under it, a pinch, or a double tap), and set
Anmerkungen on it with **Anmerkung**, exactly as on a plan. Its Anmerkungen show up wherever a PDF's do: the open count on its card,
Offene Punkte, the Protokoll, and ARCHOS can answer and set them. A phone photo
taken in portrait stands upright, for you and for ARCHOS alike. Other pictures
(GIF, BMP, SVG, TIFF) show as the picture itself.

### Word, Excel and PowerPoint files

Office files (`.docx`, `.xlsx`, `.pptx`, their older and OpenDocument
counterparts, and `.rtf`) open in the preview as a **PDF preview**. ARCHOS
converts the file to a PDF and shows that in the same viewer as any other PDF,
so a citation to an office file opens the document instead of only offering a
download. The pane says that it is showing a PDF preview of the original.

**Download always gives the original file**, unchanged. The PDF is a copy for
reading; nothing is edited or replaced.

What to expect:

- The first time an older file is opened, the preview shows „PDF-Vorschau wird
  erstellt…“ while it is converted. Files uploaded since the change are
  converted during upload.
- The PDF is LibreOffice's rendering, not Word's or Excel's. Layout can shift a
  little, and a font the server does not have is replaced by a similar one.
- A citation to a Word document or a PowerPoint slide opens at the page it
  came from. A citation to an Excel sheet opens at page 1, because one sheet can
  print across several pages.
- If conversion is not set up for your installation, or fails for a file, the
  pane shows the placeholder and the Download button as before.

**Pictures in Word and PowerPoint files are read.** ARCHOS indexes these files
from the PDF, the same way it reads a PDF you upload: a photo, a pasted drawing or
a rendering on a slide gets a description, and a question about it can find it
and cite it. PowerPoint speaker notes are still read from the original file,
because the PDF leaves them out. Excel files keep being read sheet by sheet, as
tables.

- While the PDF is being made, the upload shows „Wird gelesen“. It turns into
  Ready once the file is indexed, which for a large deck can take a few minutes.
  The conversion is a background job that survives a server restart; a folder of
  hundreds of files is worked through in turn and does not delay other offices.
- Files uploaded before this change keep their old index: their text is
  searchable, their pictures are not, and a Word citation opens at page 1.
  Choose „Erneut lesen“ in the file's ⋯ menu to have it read the new way.
  Uploading the same file again does not: identical bytes of a file that was
  read are skipped as „Unverändert“. Until the new reading finishes, answers use
  the old one.
- A diagram drawn with Office shapes or SmartArt is not a picture to ARCHOS.
  Its labels are text and are found; its layout is not described.
- If the PDF cannot be made, the file shows „Lesen fehlgeschlagen“ with the
  reason, and „Erneut lesen“ tries again. It stays stored and downloadable.
  Excel files are the exception: they are still read, only without a thumbnail.

Why it works this way: [ADR-0070](../adr/0070-office-files-are-viewed-through-a-pdf-rendition.md)
for viewing, [ADR-0071](../adr/0071-word-and-presentation-files-are-indexed-from-their-rendition.md)
for indexing.

### DXF files (Katasterauszüge and other CAD drawings)

A `.dxf` opens in the preview as a PDF sheet drawn **to scale**: the most
detailed standard scale that fits on A4 or A3 (larger sheets for larger
drawings), in a frame with a scale bar and a title block. A Katasterauszug of
150 × 100 m comes out at 1:500 on A3. **„Als PDF herunterladen“** in the file's
⋯ menu, in the list and in the preview, gives you that PDF to print or attach;
Download still gives the original DXF. The same entry gives the PDF of a Word,
Excel or PowerPoint file.

**A Katasterauszug is read, not only shown.** After the drawing comes a page
„Grundstücke“ listing every parcel in the file: its number, Katastralgemeinde,
whether it is in the Grenz- or the Grundsteuerkataster, its area as drawn in the
map, and the parcels it borders. You can ask about them in the chat („Wie groß
ist 123/4, und wer grenzt an?“) and the answer cites that page. The area is
computed from the drawn boundary: in the Grundsteuerkataster it is graphic, and
it is never the Flächenausmaß in the Grundbuch, which the page says too.

**And measured.** The agent reads the drawing's geometry, not the picture of it,
so it can answer what a page of text cannot: how long the boundary to 123/5 is,
how far each house stands from each boundary, what remains buildable after 3 m
on every side and 4 m towards a neighbour, and what a coverage of 40 % or a
floor-area ratio of 1.2 allows. The setbacks and limits are the ones you give or
the agent looks up in the Bebauungsplan or the building code; the drawing holds
none. Each answer carries the same caveat as the page: in the
Grundsteuerkataster a distance is as drawn, not as surveyed. For any other DXF
the agent finds labels and says what each layer holds („wie viel Fläche liegt
auf GRÜNFLÄCHE?“); buildings there are the closed outlines on the layers you
name.

What to expect:

- The scale comes from the unit the file names. A file that names none is drawn
  to fit the sheet, and the title block says „Nicht maßstäblich“.
- **Messen** works on the sheet as on any plan. The tape does not take the
  scale from the title block on its word: set it once under „Maßstab prüfen“
  on the scale bar in the frame, and lengths and areas follow.
- The text in the drawing (parcel numbers, street names, labels) is searchable
  in the viewer and is what the file is indexed by, so a question about a parcel
  number finds the file.
- A Katastralmappe from BEV is drawn in BEV's own plot colours (parcel
  boundaries black, buildings red, land use green), and the title block names
  the Katastralgemeinde and the coordinate system. Where parcels are in the
  Grundsteuerkataster it says that their boundaries are graphic and not legally
  binding: a distance to the boundary for a submission needs a surveyor's plan.
- Any other DXF is drawn in black, with its own line weights, as a CAD plot is.
- Boundary points are marked in a simplified form; land-use symbols are not
  drawn. Only the model space is drawn, not paper-space layouts. DWG files are
  not shown yet.
- A file that cannot be read („Diese DXF-Datei ließ sich nicht lesen“) needs to
  be exported again from the CAD program; reading it again will not help.
- A whole Katastralgemeinde takes up to a minute; the parcel list covers about
  4,000 parcels and says how many it left out beyond that.

Why it works this way: [ADR-0152](../adr/0152-dxf-drawings-are-viewed-through-a-pdf-the-backend-draws-to-scale.md) (the PDF) and [ADR-0153](../adr/0153-a-dxf-drawing-is-a-site-the-agent-measures.md) (the measuring).

---

## Project-Scoped vs Session-Scoped Documents

| Scope | Collection Pattern | Visibility | TTL Cleanup |
|-------|--------------------|------------|-------------|
| **Bürobibliothek (org-wide)** | `archiv_{orgId}` | Every project in the organization | Never (persistent) |
| **Project** | `proj_{projectId}` | All project members | Never (persistent) |
| **Session** | `s_{conversationId}` | Only within that conversation | Deleted after 24 hours (configurable via `COLLECTION_TTL_HOURS`) |

Session-scoped collections are prefixed with `s_` and are automatically reaped by the `TTLCleanupMixin` background thread that runs periodically (every `TTL_CLEANUP_INTERVAL_SECONDS`, default 3600s).

### The Bürobibliothek (ADR-0024)

The **Bürobibliothek** (English UI: *Office library*) is a top-level document store
that lives above projects, reachable from the navigation (Bürobibliothek). It is a page
like the Ablage, beside the sidebar, with the same head: the office's name over the
title, the search („In der Bürobibliothek suchen …“), „Auswählen“, the bin, „Hochladen“ and ⋯,
and the places **Dateien** and, where your office has them, **Normen & Richtlinien**. Until
October 2026 it was called „Archiv“; the URL `/app/office-shelf`, the permission
`org:office_shelf:manage` and the collection `archiv_{orgId}` keep that name. It is a
different thing from the „Stilllegen“ action on a project document. Anything uploaded there is shared with **every
project in your organization** — every project's chat automatically searches the
Bürobibliothek alongside its own documents and the base corpus, with no per-project
re-upload. Any member can browse, preview, and download Bürobibliothek documents;
uploading and deleting require the **`org:office_shelf:manage`** permission (org admins
have it). It is the same workspace as the project Files tab — upload, ingestion, preview and folders. Every organization has one.

The Bürobibliothek is the project Files workspace over the office's shelf: **one
component, two shelves** (`FileWorkspace`; see
[`docs/ux/file-upload-and-explorer.md`](../ux/file-upload-and-explorer.md#one-workspace-two-shelves)).
Everything described for a project's Ablage above — folders, moving files by
menu or drag, uploading a whole folder, the cards/list toggle, filters and sort,
search, the preview and its `?doc=` link — works the same here, with the same
words, and it looks the same: the header of a project section, the same cards and
rows. What is specific to the office:

- **Folders** — the office's own tree, separate from every project's. Members
  with `org:office_shelf:manage` create, rename, move and delete folders and re-file
  documents. Everyone else can open folders, search, filter, preview and download
  but sees no upload, drag, create, rename, move or delete.
- **The Papierkorb** (ADR-0195) — deleting a folder or a document in the
  Bürobibliothek moves it, with its subfolders and documents, to the Bürobibliothek's
  own bin, exactly as in a project: *"Move the folder 'Leitfäden' to the bin? …"*,
  the toast says until when it can be restored, and it is gone from every listing,
  search and answer at once. The bin glyph in the head opens the bin as a window
  (`?bin=1`), listing what was deleted, by whom and until when it stays; for 14 days
  it can be restored to where it was, and found by search again, then it is deleted for good.
  Every member sees the bin; restoring and „Endgültig löschen“ need
  `org:office_shelf:manage`. A folder or document under a legal hold cannot be
  deleted. In every Papierkorb (a project's, the Bürobibliothek's and Meine
  Ablage's) you can tick several entries and **„Wiederherstellen“** them together,
  and whoever may delete for good there finds **„Papierkorb leeren“**, which first
  asks how many entries go for good; both run on the server and report in one toast,
  naming what stays (a legal hold, a missing right, a folder name already taken). Normen & Richtlinien keep their own way out: deleting a topic moves its
  norms up a level as before, and a norm is removed with its own „Entfernen“ there,
  not through the bin (a deleted norm's project reference reads „entfernt“ while it
  lies in the bin).
- **Cards as in a project** — a Bürobibliothek card is a project's card: no kind
  chip and no provenance line of its own. There is no "verified" marker — the
  Bürobibliothek has no review workflow.
- **Category filter** — the filter menu offers „Kategorie“, derived from the
  controlled ingestion tags actually present on the loaded documents (document
  type + OIB discipline). Categories come from the documents themselves;
  creating custom categories is not (yet) supported. This filter is on every
  shelf, not only the Bürobibliothek.
- **Search** — as in a project: typing filters the listing by file name, ingestion
  tags and the AI description, across every folder; Enter runs the semantic
  search over the whole Bürobibliothek. A semantic search that cannot RUN says so and
  offers to run the same query again — it is never reported as "no matches".
- **No assignments and no „Frage zur Datei“** — collaboration is project-scoped
  and the Bürobibliothek has no project chat to ask in.
- **A document that failed to index** carries the reason on its card, and the
  card's ⋯ menu offers „Erneut lesen“ for it, the same retry the preview
  has, where the failure is actually read. An indexed document gets the same
  action behind a confirmation, to read it again. A document with no known
  state gets neither, and only someone who may manage the document sees it.

---

## How Documents Become Searchable

Ingestion turns raw files into a searchable knowledge base:

1. **Text extraction** — `SimpleDirectoryReader` reads the file content
2. **Optional multimodal extraction** — PDFs can have tables extracted (pdfplumber) and images/charts extracted (pypdfium2) with VLM-generated captions (NVIDIA nemotron-nano-12b)
3. **Chunking** — Text is split into overlapping segments (default: 1024 tokens, 128 overlap)
4. **Embedding** — Each chunk is vectorized using NVIDIA's `llama-nemotron-embed-vl-1b-v2` model
5. **Storage** — Vectors are stored in Qdrant under the target collection
6. **Summarization** — Optionally, a one-sentence summary is generated for each document (configured via `generate_summary` + `summary_model`)

At query time, the AI searches across all collections in scope (see [Knowledge Search](knowledge-search.md) and [Collection Scoping](../technical-reference/collection-scoping.md)).
