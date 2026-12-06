# BCF: issues on the model, in and out of the office's tools

Status: live, plan of record 2026-12-05. Replaces the unmerged handover
`docs/roadmap/model-collaboration.md` on the branch `claude/model-collaboration-bcf`
(2026-10-29 to 10-31), whose decisions it keeps and whose code it rebuilds on
today's annotations. B1 to B5 are built on `feat/complete-bcf-support` (2026-12-05); loading
its files in the real tools is still open (below). Reads with [`document-annotations.md`](../architecture/document-annotations.md)
and [`bim-models.md`](../user-guides/bim-models.md).

## What is true when this is done

An architect opens the structural engineer's model, cuts it at the first floor,
picks the beam and the two columns and writes "bearing missing", assigns it to a
colleague, due Friday. The colleague gets it in their inbox and lands on exactly
that view. The office sends the round as a BCF file; the engineer opens it in
Revit, ArchiCAD, Solibri or BIMcollab and the same topics sit on the same
elements, with the same camera, section and picture. The engineer answers two,
closes one and adds three of their own; the file comes back, and the workspace adds
their replies and status changes to the marks it already has and the three new
topics as new marks. Nothing is imported twice. When the next model revision
arrives, the open marks move onto it by GlobalId and say what is gone.

## What BCF is, in the parts that matter

The BIM Collaboration Format (buildingSMART) exchanges **issues about a model,
never the model**. A file (`.bcfzip`, BCF-XML) or a server (BCF-API, REST) holds
**topics**: a title, description, type, status, priority, labels, assignee, due
date, stage, author and dates; a thread of **comments**; one or more
**viewpoints**, each a camera (perspective or orthographic), section planes,
which elements are selected, hidden or coloured by IFC GlobalId, and a snapshot
image; references to documents and to related topics. 2.1 (2016) is what every
tool reads; 3.0 (2021) moves comments and viewpoints inside the topic, makes
type and status a declared vocabulary (`extensions.xml`), drops `Index` for
`ServerAssignedId`, and adds `DocumentReferences` by GUID.

Offices meet BCF in three ways, in this order of frequency:

1. **The coordination round.** Each discipline exports IFC; the coordinator
   runs clash and model checks (Solibri, BIMcollab, Navisworks) and sends
   a BCF file; each planner works their topics in their CAD's BCF manager and
   sends the file back. This is a file going round, with status as the shared
   truth.
2. **A BCF server** (BIMcollab Nexus, Trimble Connect, Dalux, Catenda) that every
   CAD plug-in syncs with. The same data over BCF-API.
3. **Check results** handed to the CAD: our Prüfbuch export does this today.

## What exists on develop

| Piece | Where | State |
|---|---|---|
| Prüfbuch findings as BCF 2.1, one topic per requirement, selection only | `apps/workspace/bff/bim/bcf.ts`, `app/api/projects/[id]/bim/checks/export` | built; no camera, snapshot, assignee or due date |
| A review meeting's minutes as BCF 2.1, no viewpoints | `apps/workspace/bff/review-meetings/bcf.ts` | built |
| Anmerkungen with kind, status, Zuständige, Frist, thread, mentions, photos, inbox, carry, Protokoll, guests | `apps/workspace/bff/annotations/` | built, on PDF pages only: `page`, `x`, `y` are `NOT NULL` |
| The model viewer: camera presets, one horizontal section, selection, capture | `apps/workspace/ui/features/bim/` | built; no mark on a model |

## The thesis

An Anmerkung already is a BCF topic: a numbered mark with a kind, a status, a
Zuständige, a Frist, a thread, an inbox row and carry-over. What a model adds is
only **where the mark sits**: a viewpoint instead of a box on a page. So this
work adds a second anchor to the one record and leaves the lifecycle alone. One
thread, one status set, one inbox, one Protokoll for drawings and models. A model
issue with its own table, list or vocabulary would be the second product
[VISION principle 8](../../VISION.md#principles) warns about.

BCF stays at the edge. It is the vocabulary of the export and the import; inside,
the words are [`CONTEXT.md`](../../CONTEXT.md)'s.

## Everything BCF support touches, and what we do about each

| Concern | Decision |
|---|---|
| **The anchor** | An immutable `annotation_viewpoints` row shaped as a BCF viewpoint: camera, ≤ 6 planes, selection ≤ 500, visibility with exceptions ≤ 2000, colouring, pin, snapshot. All in IFC world coordinates (Z up, metres), never the viewer's shifted frame, or an export lands the camera kilometres away. A mark says which anchor it has (`anchor`: `page` or `view`). A view mark is a point on page 1, which is its view's picture, so every place that lists, numbers, carries or prints marks by page and box keeps working unchanged; the CHECK `document_annotations_view_is_a_pin` holds it there. A mark gains views (a new one per carry or import), never loses one. |
| **Capture and restore** | The viewer reads its live camera, not a preset, converts to IFC world, and captures one full frame downsized to ≤ 1500 px JPEG (the BCF recommendation). "Go to view" restores camera, cut, visibility and selection, and says how many elements this model lacks. |
| **Version** | Export 2.1 by default (every tool reads it) and 3.0 on request, from one mapping. Import 2.0, 2.1 and 3.0 through one reader. |
| **Vocabulary** | Kind ↔ `TopicType`, status ↔ `TopicStatus`; 3.0's `extensions.xml` declares ours. On import, foreign words map to the nearest of ours (Issue, Clash, Error → defect; Request, RFI → question; Closed, Done → resolved; Rejected → dismissed) and the file's own word is shown under the annotation's opening message. A `proposed` mark (the agent's suggestion nobody took over) never leaves the office. |
| **Identity of a topic** | Our topic `Guid` is the mark's id. A foreign topic's Guid is kept on the mark (`source_topic_guid`, unique per model document), so the same file twice adds nothing. |
| **The round trip** | The case offices actually have. Importing a file that carries topics we exported (Guid = a mark's id) or imported before updates those marks: comments we do not have are added (by comment Guid), and a closing the file made after our last change is applied as the importer's move. A file never reopens a mark; a status we changed later is kept and the difference reported. Never a duplicate, never a silent overwrite. |
| **People** | `AssignedTo` and comment authors are emails. One who may write the document becomes the Zuständige. An imported topic or reply is always the importer's and shows the original author and date as „Name (BCF)“, since a file can name anyone; an assignee who is not in the office is named under the opening message. Export writes our people's emails. |
| **A topic without a view** | Skipped on import and counted (`no_view`): a model mark needs a place. Framing one from element boxes on the server is a later slice. |
| **Which model** | A mark belongs to one model document. The import runs on the model the person has open, or on the model they pick for a BCF file in the project's files, and warns when the file's header names another IFC project or file. GlobalIds the model lacks are counted, not dropped silently. |
| **New revisions** | A person carries open marks to the model's next Fassung: a new viewpoint with the same camera and only the GlobalIds still present. None left: the mark keeps its last view and says so. Never automatic on upload. |
| **Untrusted files** | A `.bcfzip` is hostile input: walk the central directory before inflating, bound members, sizes and paths, inflate only what a topic names, count while inflating; parse XML without DTDs or external entities. |
| **Rights** | Export reads what the reader may read (`documentVisibleTo`), import needs write on the model document. Snapshots live under the document's tenancy and go with it. |
| **The agent** | Equal client (ADR-0055): operations to read a mark's viewpoint, export and import BCF. The agent sees a model mark as its GlobalIds and their IFC data, never as a picture it claims to read. |
| **Observable** | PostHog: marks set on models, exports by version, imports with imported / updated / skipped / failed counts. Nothing calls a model, so nothing goes to Langfuse until triage. |
| **Drawings in BCF** | Later. 3D readers expect components or a camera; a page mark goes out with its snapshot and a document reference, no camera. The minutes export does topics without viewpoints today. |
| **BCF-API server** | Not now. Files reach every tool and need no OAuth client per vendor. Build the server when a customer names the tool that will call it; the field names already follow the API so it is an adapter, not a rewrite. |

## The slices

Each ships alone, in this order.

| # | Slice | Done means |
|---|---|---|
| B1 | **Viewpoint anchor.** Migration, schema, create a mark with a viewpoint, read the viewpoint and the snapshot, the agent operation | a model mark reaches the inbox, Frist reminder, mentions, Protokoll and Offene Punkte unchanged; every CHECK refused in `db:test:rls` |
| B2 | **Marks in the model viewer.** Set a mark on the current view, the review's list and thread beside the model, pins in 3D, "go to view", the `?mark=` link | a person sets, answers and closes a mark on a model at 1440, 1024 and 390 px |
| B3 | **Export.** Model marks as BCF 2.1 and 3.0 with camera, planes, selection, visibility, snapshot, assignee, due date and comments, valid against the buildingSMART XSDs | the file validates in every part on every test run, and reads back field by field |
| B4 | **Import with round trip.** New topics become marks; known topics take new comments and later status changes; a summary says what became of each | importing our own export changes nothing; importing it after a comment and a status change adds exactly those |
| B5 | **Carry to a new model Fassung** by GlobalId | "3 of 3 elements in revision 4 · carry over" |

Later, each its own decision: drawing marks as BCF topics with a snapshot;
The agent triaging an imported round (duplicates by overlapping GlobalIds, earlier
marks on the same elements, a proposed Zuständige, each a Vorschlag); Prüfbuch
findings as proposed model marks so the second BCF writer goes; topics without a
viewpoint framed on the server from element boxes; a BCF-API 3.0 server.

## Open questions

- **A wide camera in 2.1.** The 2.1 schema allows a field of view only from 45 to
  60 degrees, so a wider view goes out clamped and looks narrower in the other
  tool. 3.0 keeps it. Whether to warn in the export menu is open.

- **Loading in the real tools.** The XSDs and IfcOpenShell's BCF reader prove the
  file; ArchiCAD's BCF manager, Revit with BIMcollab Zoom and Solibri are each
  one manual test with the file B3 writes. Until then, "loads in ArchiCAD" is
  unverified and is said so.
- **Guests on models.** Guests come into one sheet's review by a link (ADR-0214).
  Whether a guest may open a model's marks, and what of the model they may
  see, is not decided; until it is, outside parties take part through the file.
