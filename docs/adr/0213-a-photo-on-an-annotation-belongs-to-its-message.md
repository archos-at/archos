---
status: accepted
date: 2026-12-04
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A photo on an annotation or a reply belongs to its message, and is seen by whoever sees the annotation

## Context and Problem Statement

The round-6 drawing review lets whoever writes an annotation, or answers in its
thread, add a photo: the site as it is, a sketch on paper, a screenshot of a
schedule. The composer has an image button, and the thread shows each photo
small under its message and large on a click. Guests of the round write and
answer too (ADR-0210), and a guest sees only what is shared with them.

Where does such a photo live, and who reads it?

## Decision Drivers

* Exactly who sees the annotation sees its photos: the office, and the guests
  in `shared_with`. Nothing office-only reaches a guest, and the server decides.
* A guest's photo comes from outside the office.
* A photo that never went out with a message must not stay readable or pile up.
* The message and its photos land together, or neither does.

## Considered Options

* A project document per photo, linked from the message.
* The message's own attachment, in a table of its own.

## Decision Outcome

Chosen: **the message's own attachment**. A project document is filed in a
folder, ingested, searched, counted and shown to every project member by the
folder's rule, and never to a guest; a photo in a thread is none of that. Its
reader is the annotation's reader, so it takes the annotation's rule.

**The table.** `annotation_photos` (migration 0303): one row per photo, with
its document, its adder, when it was added and attached, its bucket and key,
its type and size, the small copy's key, type and size, and how it was
admitted. `annotation_id` and `reply_id` say which message it belongs to; both
are null while it is a draft. RLS: `organization_id = current_org()`.

**Upload first, attach with the message.** The composer uploads each photo as
it is picked, so the message is not held up by its bytes. The row is a draft
only its adder reads. The annotation's create, or the reply, names its drafts in
`photoIds`, and they are attached in the message's own transaction; an id that
is not the writer's own unsent photo on that document refuses the message. An
unsent photo is deleted when its composer goes, and one older than a day when
its adder adds the next photo to the document; at most 12 wait per person and
document, at most 6 go with one message.

**One read check.** `readableAnnotationPhoto` in
`apps/workspace/bff/annotation-photos/service.ts` answers for the office and for a
guest: a sent photo to every office reader of the document, and to a guest of
the round when its annotation is shared with them or with `'*'`; a draft to its
adder only. The guest's session, built apart, calls the same function.

**What is admitted.** JPEG, PNG and WebP by their sniffed bytes, up to 10 MB;
the small copy up to 256 KB. HEIC is converted to JPEG in the browser where it
can be and refused by name where it cannot, so the person is told to export a
JPEG. A member's photo is admitted like any upload (ADR-0086). A guest's photo
is bytes from outside the office: ClamAV scans it first and it is refused
unless clean, fail-closed (ADR-0157); a CHECK holds every guest row to
`scan = 'clean'`.

**The small copy is the browser's.** The workspace has no image library of its
own on the server, so the browser draws the small copy (480 px, JPEG) as it
uploads; the thread shows the photo itself where none was made.

**The bytes** sit in the document's bucket under
`org/<org>/annotation-photos/<document>/`. Deleting the photo, its annotation or
its reply discards them; erasing the document removes the prefix.

### Consequences

* Good: a photo can never be seen by someone who cannot see its annotation,
  and a guest's read goes through the same check as the office's.
* Good: a photo is not a document, so it is not ingested, searched or listed,
  and does not count against the project's files.
* Bad: a photo in a thread is not findable in the project's files. Someone who
  wants it there downloads it and files it.
* Bad: the small copy depends on the writer's browser; a browser that cannot
  draw one sends the photo alone, and the thread loads the photo itself.

### Confirmation

* `apps/workspace/bff/annotation-photos/read-check.spec.ts` and
  `service.spec.ts`: an office-only annotation's photo is refused to a guest,
  a shared one is given, a draft only to its adder, the limits of type and size,
  and a guest's photo scanned first.
* `apps/workspace/bff/annotation-photos/repository.integration.spec.ts`: a
  reply's photo lands on that reply, a guest's unscanned row is refused,
  another organization reads nothing.
* `apps/workspace/app/api/documents/[id]/annotations/photos.route.spec.ts`:
  photos attach in the message's own write, and the thread shows each under
  its own message.
* `rls-coverage.spec.ts` and `authz-coverage.spec.ts`: the table is behind
  `secure_table`, the routes declare `authz`.
