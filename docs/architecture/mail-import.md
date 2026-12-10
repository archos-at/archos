# Outlook archive import

A member imports an Outlook archive (`.pst`, or the `.ost` Outlook caches from
Exchange) into a project's Dateien. Each mail's attachments go into a folder
of its own, and its text becomes a section of the project's E-Mail-Verläufe,
the same Verläufe mail to the project's address is filed into
([ADR-0137](../adr/0137-mail-sent-to-a-project-waits-until-a-person-files-it.md),
[`inbound-mail.md`](inbound-mail.md)). Why it is built this way:
[ADR-0085](../adr/0085-outlook-archives-are-read-by-range-and-filed-as-the-person-per-mail.md)
and its 2026-10 amendment.

## Two ways mail reaches a project

| | Mail to the project's address | An Outlook archive |
|---|---|---|
| Who decides | a person, per part, in the E-Mail-Eingang (or their standing follow, text only) | the person who starts the import: starting it is the decision |
| Where the text goes | a section of an E-Mail-Verlauf | a section of an E-Mail-Verlauf, the same ones |
| Sender trust | DKIM and DMARC checked: `*_verified` / `*_unverified` | `not_checked`, headed „aus dem Outlook-Archiv“ |
| Original `.eml` | kept as evidence beside the section | none: the import never had the message's bytes |
| Duplicates | `already_filed` when the project holds the Message-ID | skipped and counted `already_in_project` |

## The flow

```text
browser                     BFF (frontend)                     file service         backend (api)            BFF (bff-jobs)
  │ POST mail-imports  ──────▶ flag, write access, quota,
  │                            the import's row
  │ PUT parts/1..n (32 MiB) ─▶ exact size? upload ─────────────▶ one file per part,
  │                            its id on the row at its number
  │ POST complete ───────────▶ every part held?
  │                            enqueue mail_import ────────────────────────────────────────────────────▶ slice:
  │                                                                               ◀── POST messages ─── page from cursor
  │                                                            ◀── range GETs ─── libpff walks
  │                                                                               ◀── POST attachment ─ per file
  │                                                                                                     open upload batch
  │                                                                                                     uploadDocument ×n
  │                                                                                                     write entry (Verlauf, lease)
  │                                                                                                     advance cursor
  │                                                                                                     … until the budget:
  │                                                                                                     render each touched Verlauf once
  │                                                                                                     … until done:
  │ inbox: imported / stopped ◀─────────────────────────────────────────────────────────────────────── seal batch, delete staging
  │ inbox: what arrived       ◀── reconciliation / sweep, once every filed document has been read
```

- **Start.** The person uploads the archive in Dateien like any file, with
  Hochladen or a drop; the shelf hands it to the import instead of storing it
  ([`file-upload-and-explorer.md`](../ux/file-upload-and-explorer.md#an-outlook-archive-is-uploaded-like-any-file)).
- **Upload.** `lib/mail-import/client.ts` sends the parts the server does not
  hold yet, three at a time. A failed part is retried for fifteen minutes,
  waiting while the browser is offline, so a Wi-Fi roam or a closed lid does
  not end a send of hours. The send is held by the tab, not the dialog
  (`features/documents/lib/mail-import-send.ts`): the person can go on working
  in the workspace, and only closing the tab stops it, after the browser asks. A send
  that broke off is resumed by choosing the same file again (`GET …/[importId]`
  lists the held parts); a file whose modification time changed since is
  refused, because its parts would not fit the ones already sent.
- **Staging.** Each part is a file of the file service (`apps/files`) in the
  project's home, under a new id written at the part's number into
  `mail_imports.part_file_ids` (`recordMailImportPart`; a part sent again
  replaces its file, and the one it replaces is forgotten). The archive is
  never joined: byte `o` of the archive is byte `o mod 32 MiB` of part
  `⌊o / 32 MiB⌋`. It stays in parts for two reasons. A request body above the
  app's body limit is cut short without an error
  ([`gotchas.md`](../contributing/gotchas.md), `proxyClientMaxBodySize`), so
  the browser cannot send an archive as one body; and the service refuses a
  file above `FILES_MAX_BYTES` (1 GiB by default), where an archive may be
  25 GB.
- **Reading.** The BFF names the archive to the reader as
  `{ organization_id, parts, part_size, size }` (`archive-client.ts`): the part
  files in order, the size of a full part and the archive's size, and no URL or
  key. `agent_host.mail_archive` reads it through `RangeFile`, a file object
  over range reads of the part files (`GET /v1/files/{id}/bytes` with `Range`,
  as the office, `agent.common.file_service.file_range`) with a 64 MiB block
  cache; a read that crosses two parts asks each for its own bytes.
  Items are numbered depth-first over the mail tree, so a position is a cursor.
  The folder tree and each folder's message count are read once when the
  archive opens (`Archive._folders`, `total` in `mail_archive/reader.py`), so
  they cost no message reads; no route returns them yet. Each mail also carries
  what threads it, for the E-Mail-Verläufe it renders into: `in_reply_to`,
  `references`, and `conversation_index` (`PR_CONVERSATION_INDEX` base64, the
  same bytes an inbound mail's `Thread-Index` header carries; one derivation,
  `threadIndexGuid` in `lib/mail-thread/mail-threading.ts`, held to
  `contracts/thread-index.json` from both sides), and the Bcc of a sent item. An
  open archive is cached under the office and its part files in order
  (`ArchiveParts`), so another office naming the same parts opens its own, and
  the file service refuses that read. A slice reads pages of
  20 messages, and one read of the archive (a page, an attachment) may take
  90 s (`MAIL_IMPORT_PAGE_SIZE`, `MAIL_ARCHIVE_READ_TIMEOUT_MS` in
  `lib/mail-import/config.ts`).
- **Filing.** `lib/mail-import/job.ts` runs on the BFF job queue as the person
  who started the import, 120 s of filing per slice, checked before every
  attachment. `filing.ts` files one mail: its folder (only when it has an
  attachment to file; a mail without one gets none), its attachments through
  `uploadDocument` at `bulk` ingest priority, each carrying the mail it came
  with (`mail_origin`, `sender_trust: not_checked`), then its text as an entry
  of an E-Mail-Verlauf (`lib/mail-thread/archive.ts`, below). The cursor moves
  past a mail only after its text is written. A retried mail files into the
  folder it had, under the same names, so each file is the same document again
  (a new version, or `unchanged` once indexed), never a second one; its entry's
  id is the import's and the mail's (uuid5), so the retry finds it and writes
  nothing twice. Every upload
  carries the import's upload batch (below). A file it filed that the content
  gate still holds or has quarantined (ADR-0086) counts as filed and is not
  uploaded again, since a quarantined file refuses every re-upload. A held file
  somebody else put under that name is never replaced: the mail takes the next
  free name (`… – Plan (2).pdf`).
- **Folder access (ADR-0087, ADR-0088).** Every slice first checks that the
  person may write the archive's folder, or, before it exists, the
  `E-Mail-Import` root folder (found by name, so one with its own access list
  is judged as it is). A refusal ends the import `failed` with `access` at once,
  instead of a refused folder creation per slice until the streak runs out. The
  action is offered only to a reader whose project-root access is `write`
  (`projectRootAccess`), because the import files its folder at the root.
- **Retries.** A passing failure hands the import to a fresh job that waits 1,
  5, 15, 30, 60, then 120 minutes; filing a mail resets the streak. The
  background-work sweep (`sweepStaleMailImports`) gives an import that has made
  no progress for 30 minutes and has no live job a new one, counted on the same
  streak; past the sixth the import ends `failed` with `stalled`. These retries
  are the import's own (`mailImportHandler`, `handOn` in `job.ts`): the failed
  job ends `done` and a new one is queued, so the queue never spends an attempt
  on them.
- **Sharing the job pool.** An import runs for hours, so its claim yields its
  slot every ten minutes between slices (`workers/jobs/runner.js`), and the
  fair claim lets other organizations' work in before it continues.

## What a mail becomes

```text
E-Mail-Import/
  Postfach Bauleitung 2025/            ← the archive's name (" (2)" for a second import)
    Mag. Huber 2025-03-12.md           ← an E-Mail-Verlauf the import opened: `{Gegenüber} {yyyy-mm-dd}`
    Posteingang/Behörde/               ← the Outlook folder path
      2025-03-12 14.05 – Statik Huber/ ← one folder per mail WITH attachments: date, time (Vienna), sender
        2025-03-12 14.05 – Statik Huber – S-101_C.pdf  ← each attachment, prefixed
```

The subject is never in a name. A filename is unique within its folder
(ADR-0200), so a name is probed in the mail's own folder only
(`findLiveDocumentByFilename` with that folder): the same name in any other
folder is another document, and the import never touches it. In the mail's
folder, a document of the name whose screening has passed takes the attachment
as its next Fassung; one still held is the import's own earlier filing when this
person uploaded it, and is numbered otherwise (`… – Plan (2).pdf`). Two
attachments of one run whose names differ only in case are numbered as well,
because the folder holds a name once in any case.

### The mail's text: E-Mail-Verläufe

**No note per mail.** Each mail's text is an entry (`mail_thread_entries`,
`source = 'archive'`, `sender_trust = 'not_checked'`, `filed_via =
'archive_import'`, no original) of an E-Mail-Verlauf, and a Verlauf's Fassung is
the Markdown rendition of its entries (`lib/mail-thread/render.ts`). Per mail
(`appendArchiveEntry`):

1. **Dedupe by Message-ID.** An entry of the project that received the same id
   (from the address or any archive) means the text is there already: skipped
   and counted `already_in_project`; the attachments are filed all the same.
   The other way round, an inbound mail whose id an archive entry holds is
   flagged `already_filed` by the receive job (`findFiledMessages`).
2. **Match strictly.** The ladder of `lib/mail-thread/mail-threading.ts`, but
   the import joins a Verlauf only on `reference` or `thread_index`, each with
   an equal base subject, or when a Verlauf already cites this mail's own
   Message-ID (`referenced`) under the same subject: the archive is walked
   folder by folder, so a reply is often filed before what it answers. Never on
   a subject or a shared party alone: nobody looks at the import's choices.
3. **Only into a Verlauf the person may write**: its document live and readable
   for them (`findWritableThread`) in a folder they may write, with room (200
   entries, 2 MiB less a 1 KiB margin for the name). Otherwise the next match,
   else a new Verlauf in the archive's folder.
4. **Written under the render lease.** The entry, its Message-IDs and one
   `mail_thread_entry_attachments` row per attachment (filed as document and
   Fassung, or `not_filed` with the import's reason: `type` →
   `type_not_accepted`, `embedded_message` → `unreadable`, the rest 1:1; inline
   pictures have no row) in one transaction, and the Verlauf marked
   `render_pending_at`. A lease another writer keeps past 15 s ends the slice
   with `notBefore` (no failure counted); the retry resumes into the mail's
   folder.

**One Fassung per Verlauf per slice** (`renderPendingThreads`). When filing
stops (budget, end of archive, a cancel, a passing failure), every Verlauf with
entries of this import and `render_pending_at` set is rendered once, under its
lease, and uploaded as the person through `uploadThreadVersion` at `bulk`
priority into the import's Verlauf batch. A Verlauf the import opened is named
`{Gegenüber} {yyyy-mm-dd}` when first rendered: the first recipient of a mail
the importer sent (From = the import's `user_email`), else the sender, by name,
else address, else the locale's „Unbekannt“; the day is the clamped send time in
Vienna; numbered on `name_taken`, and never a document another Verlauf already
names. A Verlauf that was there keeps its name, folder and
`participant_domains` (unchecked parties widen no follow, ADR-0137). The import
completes only once the cursor passed the last item and no Verlauf still waits
for its Fassung. A render refused for good (Namensprüfung on the name, type,
size, access) gives the Verlauf up (`render_pending_at` NULL) and names it in
the import's skip list; a full quota ends the import `quota`. A refused new
Verlauf keeps its entries without a document until sweep 9 deletes the thread;
a refused existing one gets them in its next Fassung, whoever writes it.

**The words.** A Verlauf the import opens renders in the importer's locale
(preference, else the office default, else `de`: `newThreadLocaleFor` in
`lib/mail-thread/thread-locale.ts`, shared with the inbound filing job). An
archive section is headed `{dd.mm.yyyy HH:MM} · {name} ({from domain}, aus dem
Outlook-Archiv)`. The body is the text the reader chose (plain > HTML > RTF),
without what a reader cannot see: hidden HTML, tracking pixels, zero-width
characters and bidi controls ([`inbound-mail.md`](inbound-mail.md#reading-and-holding-the-receive-job), step 8);
quotes are not split off, so a section keeps the history its mail quoted.
Everything a stranger wrote is escaped by the renderer (`render.spec.ts`;
`archive.spec.ts` keeps the forged-heading, Python-terminator and
unclosed-fence cases).

### Notes written before the Verläufe

**The note was text, not Markdown the sender wrote.** Imports before the
2026-10 amendment wrote one note per mail; they stay as they are. Its frame (the subject
as its one `#` heading, the labelled headers, a rule, the body) is the only
structure in it: the subject, every header value and the body pass through
`escapeMarkdown` (`lib/text/markdown-escape.ts`), and each header is folded
onto one line. The knowledge layer cuts a `.md` into one section per `#`
heading outside a code fence, and a section is what an answer cites, so a body
line such as `## 14.10.2026 · MA 37` would otherwise be a section of the note
under a heading the Behörde never sent, and an unclosed fence in a body would
hide everything after it. The escape counts a line start where the chunker
does, after every terminator Python's `splitlines()` honours (a form feed, a
NEL, `\u2028` among them), not only where JavaScript's `^` does.

**Not filed, and named in the import's list:** attached mails (a forward's
original), files the upload path refuses (type, an empty attachment as `empty`
before its bytes are read, size, and the office's name screening,
[ADR-0086](../adr/0086-uploads-are-screened-locally-and-matches-wait-in-quarantine.md),
which reads the path of the project folder the file goes into; those folders
mirror the Outlook folders and the mail's own folder, so a term in either
counts), files into a folder
that turned read-only for the person under the import (`access`), a name another
document claimed between the probe and the upload (`name_taken`), and messages
or attachments damaged in the archive. A Verlauf the upload path refused is
named in the list by its name, with the reason. The backend reader's status becomes the
reason (`lib/mail-import/archive-client.ts`): `422` ends the import as an
unreadable archive, `413` skips an attachment as too large, `409` skips one as
unreadable. An item the archive cannot read is named by its position (`#412`),
and the row keeps the first 20 names (`SKIPPED_SAMPLES_KEPT`); the counts are
exact. The import never releases a screened
file: that release is a person's per-file decision in the upload dialog, and a
job has no person to ask. Every such refusal is a skip, never a failed slice: a
refusal left to throw is retried until the import ends `stopped`. Counted but
not named: items that are not mail (appointments, contacts, tasks). Not counted:
a mail's inline pictures (signature logos).

## What the person is told

Two inbox items, at two moments. `mail_import.completed` (or `.failed`) when
filing ends: what was filed and what was skipped („The agent hat die Anhänge unter
E-Mail-Import und die E-Mails in den E-Mail-Verläufen des Projekts
abgelegt.“). Filing ending is not reading
ending, so the files are still being screened and read then. The
`upload.completed` summary of an upload batch (ADR-0086, „Was ist
angekommen?") follows once everything the import filed has been read: what
each file became, and what the screening held back and why. The same summary a
dropped folder gets.

`lib/mail-import/upload-batch.ts` keeps two batches per import, kinds `files`
and `threads`. The `files` batch keeps the ids imports always had
(`uuidv5(<id>:<generation>)`) and a person's upload effects; the `threads`
batch (`uuidv5(<id>:threads:<generation>)`) is opened with
`ARCHIVE_THREAD_RENDER_EFFECTS` (announces completion, no placement review, no
intake reading, revision notice `marks_only`, no document check). So the person
gets one „Was ist angekommen?“ summary for the attachments and one for the
Verläufe. Each batch is:

- **Opened** by the first slice, as the person who started the import, on the
  project's shelf, announcing no files (nobody knows how many yet).
- **Found again** by every later slice without a column on `mail_imports`: the
  batch id is a UUIDv5 of the import's id and a generation number, and the
  import's batch is the first generation that is not sealed. A job handed on
  after a failure, or requeued by the sweep, lands in the same batch.
- **Rolled over** when it holds `UPLOAD_BATCH_MAX_FILES` (10 000) documents:
  sealed, and the next generation opened. Each batch gives one summary.
- **Sealed** at every ending, completed, failed or cancelled, announcing the
  documents that carry it. A seal that fails is logged, not fatal: the upload
  sweep seals a batch no file has come into for 30 minutes. The same rule seals
  it during a backoff longer than that, and the next slice then opens the next
  generation.

**The list of imports** (`GET /api/projects/[id]/mail-imports`,
`mail-import-list`) is a keyset page, newest first: 20 by default, at most 50
(`MAIL_IMPORT_LIST_PAGE_SIZE`, `MAIL_IMPORT_LIST_PAGE_MAX` in
`lib/mail-import/types.ts`), with `nextCursor` for the next. The project's
Dateien reads the first page, for the import dialog and the line it shows while
an import runs, and while an import runs reads it again when the
project's shelf says `shelf.changed` (the job announces each slice and its
end, `announceToShelf` in `lib/mail-import/job.ts`) and once a minute otherwise
(`useMailImports`). Each import shows `threadsCreated`, `threadsAppended`
(Verläufe that existed before the import and took at least one of its mails)
and `alreadyInProject` (`MailImportView`, columns of `mail_imports`, migration
0196). Whether the person already has an import open is asked
on its own (`findOpenMailImportOf`), never read off a page, so an open import
older than a page of finished ones still refuses a second start with its id.

**Who may run it.** An outside agent on the office door can do everything the
dialog does. The workspace's own agent is offered only the list, the read and
the cancel: `exposure.config.ts` hides `mail-import-start`, `-part-upload` and
`-complete` from it (`ARCHIVE_BYTES`), because the agent holds no archive and one 32 MiB part is
far past what a proposal may carry.

## Endings

| Ending | When | What the person sees |
|---|---|---|
| `completed` | The cursor passed the last item | Inbox: imported, linking to the folder; later, the upload summary |
| `failed` | Not an archive; the archive no longer stored (`archive_missing`, below); quota full; the person lost write access (to the project, or to the `E-Mail-Import` or archive folder) or left; the import's folder went to the Papierkorb; passing failures through every backoff with no mail filed; a job that kept vanishing | Inbox: stopped (its type would mail it after 30 min unread, once the inbox has a sender, `lib/inbox/delivery.ts`; none does today); the dialog words the reason (`error_code`) |
| `cancelled` | The person (or an org project administrator) cancelled; a send unfinished after 48 h | The dialog |

**An archive no longer stored.** The switch to the file service moved each
import's archive from its old key into a part file; where the object was gone,
the copy job (`bff/files/adopt-stored.ts`) cleared `staging_key` and left
`part_file_ids` empty. A slice that finds parts missing for the archive's size
ends the import `failed` with `archive_missing` before it reads or makes a
folder (`startSlice` in `job.ts`), and a part the file service no longer holds
does the same: the reader answers `410` (`MissingPartError`), the client throws
`ArchiveMissingError`, and nothing retries, because no retry brings the bytes
back. Migration 0314 failed the open imports the copy job had settled before.
The dialog says the archive is no longer stored and offers its starter
„Erneut importieren“, which picks the archive for a new import; what the old
one filed stays. An import still `uploading` whose archive was gone lists no
part as sent, so resuming it sends the archive again.

Each ending seals the upload batch and forgets the archive's part files
(`discardStaging`; `staging_deleted_at` is set only once the service has
forgotten every one, and the sweep tries again until then). What was
filed before a failure or a cancel stays, and gets its upload summary.

**A folder of the import deleted mid-import.** Nothing is filed into a folder in
the Papierkorb: the database refuses it (`GFD01`, migration 0115). When the
folder deleted is the archive's own (`E-Mail-Import/<archive>`, remembered as
`root_folder_id`) or one above it, the import ends `failed` at once (`stopped`,
the detail naming the Papierkorb), checked when a slice starts and when one
fails. It is not made again: the mails before the cursor are in the bin, so a
new folder would hold only the rest, and deleting the import's folder is a
person's word on it. Restoring the folder brings back what was filed; starting
the import again files the archive whole (` (2)`). A folder deleted *inside*
the archive's (an Outlook folder, one mail's) is a passing failure: the next
slice makes the folder again and files the mail into it.

The parts are files of the project's home (`project.<id>`), so the project's
purge forgets them with everything else of the project, an upload still open
included. Each part is forgotten by its exact id.

## Switching it on

1. The flag: create the `mail-import` WorkOS flag OFF in both environments
   and turn it on per organization
   ([`workos-provisioning.md`](../deployment/workos-provisioning.md)). There is
   no env switch; where nobody signs in it is off, as every entitlement is.
2. Data protection, before the first organization: an archive is the
   correspondence of everyone who wrote to the mailbox. The organization's Art. 28
   notice and the Art. 30 record have to cover imported correspondence; the
   Verläufe and attachments are ordinary documents afterwards and are deleted the
   way documents are.

## Known limits

- An attached mail is skipped, not unpacked into its own folder.
- Switching the `mail-import` flag off stops new imports and the completion of
  an upload (`requireEnabled` in `startMailImport` and
  `completeMailImportUpload`). An upload already started still receives parts
  and can be cancelled; it never completes, and the sweep cancels it
  (`upload_expired`) after 48 h.
- A Verlauf section names recipients by name and domain, never by address
  (`render.ts`); the Bcc of a sent item is never stored. Notes written by
  imports before the Verläufe still hold To and Cc addresses.
- An archive section keeps the quotes its mail carried; only inbound mail
  splits them off (the archive route does not run `mail-parser-reply`).
- Who started an import and then left the organization: the import ends
  `requester_left` without rendering what its last slice wrote; those Verläufe
  render with their next writer, or (one the import opened) sweep 9 removes
  them.
- Notes written by imports before the Verläufe stay as they are; nothing
  rewrites them (FU15 would, per project, opt-in). The preview draws such a note with the answer renderer (`MarkdownRenderer`,
  through `/text`), whose math and answer-dialect plugins the escape leaves
  alone: `$5 und $10` in a body is drawn as a formula, and a `:::details`
  line as a dialect block. Only the preview; the chunker reads neither.
- The BFF carries the archive's bytes; twenty gigabytes is twenty gigabytes
  through the frontend pods.
- `libpff-python` is pinned to its first cp314 release and is labelled alpha
  upstream; `PST_FIXTURE_DIR` runs `test_mail_archive_reader.py` over real
  archives when it moves.
- The import emits no PostHog event and no Langfuse trace (it makes no model
  call). What happened is on the `mail_imports` row (counts, `skipped_samples`,
  `error_code`), in the inbox item, and in the `bff` queue meters, which count
  slices, not imports. The import requeues itself after a failure instead of
  throwing, so a failing import never reaches `grid.queue.dead_total`.
