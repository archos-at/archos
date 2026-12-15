---
status: accepted
date: 2026-12-15
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# Review is a round beside the version, and a stale draft waits for a person's yes

Amends [ADR-0054](0054-document-versions-and-the-publish-door.md). The
older-upload pattern it reuses is [ADR-0216](0216-a-revision-keeps-its-title-block-and-an-older-upload-waits-for-a-yes.md).

## Context and Problem Statement

ADR-0054 stored review in the version's state: `draft → in_review →
changes_requested | approved | rejected → published`. Migration 0136 then added
`document_version_reviews`, a round per request, so the same fact lived twice.
Three problems came from that:

1. **Two encodings drifted.** 0136's backfill skipped versions in review with
   no round and refused versions with none. `approved` stayed in the CHECK and
   in every reader, though no transition has reached it since migration 0249.
2. **A draft could silently supersede a newer version.** A draft forked from
   v3, filed after a person uploaded v4, became v5 and superseded v4. Nothing
   compared the draft's starting point with what was current.
3. **The agent's writes were optional-ifMatch.** A write the agent made over
   bytes it had not read went through.

## Decision Drivers

* A person who signed a version off must never find it replaced by work begun
  before it, unless a person said yes to exactly that.
* Who can sign off (file, approve) does not change.
* Rolling back one release must still read what the newer build wrote.

## Considered Options

* Keep review in the state, add a `stale` state.
* Review is a round beside the version; standing is derived; the stale guard
  sits where a version becomes current.

## Decision Outcome

Chosen: **review is a round, standing is derived, a stale draft waits for a yes.**

* **Stored states** are `draft`, `published`, `superseded`, `discarded`.
  `in_review`, `changes_requested` and `rejected` are still read (the expand
  step, migration 0336) and never written. `approved` is gone: the migration
  moves any row to draft, or to discarded beside an open version.
* **Standing** is derived in one pure function, `versionStanding`
  (`bff/documents/version-standing.ts`): a draft with an open round is
  `in_review`; a draft whose latest round asked for changes, on the bytes that
  round decided (`decided_content_hash`), is `changes_requested`; a discarded
  version whose last round rejected it is `rejected`. The wire and the UI show
  the standing.
* **The transition table** is keyed by `(from, round, op)`. Submit opens a
  round; approve, request changes, reject and the new **withdraw** close it.
  While a round is open the draft takes no edit (409 `in-review`, next step:
  withdraw). New ops: **withdraw**, **discard**, **restore** (a draft with the
  bytes of an older version, based on the current one), **replace_file** (a
  person's upload into a draft). Every earlier row keeps its effects and
  permission.
* **`agent_own`**: the agent may withdraw or discard only its own work: it
  discards a draft it made in this conversation (`created_by_actor`,
  `created_in_conversation_id`, both immutable) and withdraws a round it opened
  here, never a person's round on its own draft. Rows older than migration 0336
  count as a person's. Since 2026-12-15 the same rule holds the agent's direct
  text write into a draft (`document-version-content-replace`), so it edits a
  filed text in one turn and the person decides once, on filing or review;
  into anyone else's draft the write becomes a proposal
  ([revisions.md](../architecture/revisions.md)).
* **Withdraw keeps sign-off where it was.** A person withdraws a round they
  requested; anyone else needs `project:edit`, the reviewer's permission
  (`requires.requesterOrReviewer`). Otherwise `documents:write` could close a
  colleague's round and file the draft that only a reviewer could publish.
* **A stale draft** is one whose `base_version_id` is not the current version.
  `file` and `approve` of it answer 409 `stale_draft`, naming the draft, its
  base and the current version. A person's `overNewer: accept` moves the base
  and publishes. The agent never sends the accept; it asks the person.
  `create`, `update` and `submit` are never refused for staleness, and the
  version list says "based on v3, v4 is newer". The promotion also pins the
  current version it checked, so an upload that lands between the check and
  the write is not superseded either.
* **Publishing a restored draft** runs ADR-0216's title-block check: 409
  `older_title_block` until a person accepts.
* **Uploads warn.** A person's upload and a mail filing that will leave an
  open draft stale say so.
* **Every agent write requires `ifMatch`**, the hash it read.

### Consequences

* Good: one source of truth for review, and the v3/v4 overwrite is closed.
* Good: the agent can tidy its own drafts without asking, and nothing else.
* Bad: until the contract step (one release later), every reader handles both
  encodings and the state CHECK stays the union.

### Confirmation

`bff/documents/lifecycle-types.spec.ts` diffs every pre-0222 row against the
new table, pins `AGENT_REACHABLE_OPS` and checks that sign-off is unchanged.
`bff/documents/version-standing.spec.ts` reads both encodings.
`bff/documents/stale-draft.spec.ts` checks the 409, a person's accept, an
ignored agent accept and the pinned current version.

## More Information

[`docs/architecture/revisions.md`](../architecture/revisions.md#freigabe-on-the-same-file)
describes the states and the guard as built.
