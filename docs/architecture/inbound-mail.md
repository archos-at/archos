# Project mail: the E-Mail-Eingang and the E-Mail-Verläufe

Every project of an office that has the feature gets an address,
`project+<slug>.<token>@inbox.example.org` (ADR-0138: one routing rule, `project@`, on a
receiving subdomain, and Cloudflare's subaddressing). A mail a project writer
sends from their own address, signed by their domain, is **filed directly, as
them**; every other mail waits in the project's **E-Mail-Eingang** until a
person files each part of it, its text and each attachment (who may, depends on
who the mail claims to be from: [the sender rule](#the-sender-rule)). A filed text becomes a
section of the conversation's one document, the **E-Mail-Verlauf**, and the
message's original `.eml` is kept beside it as evidence. A person who files a
text into a Verlauf follows it from then on, so that later signed replies from
its participants are filed without a click: the text into the Verlauf, each
attachment into the existing folder the agent suggests; only what is left
waits ([following a Verlauf](#following-a-verlauf)).

Why it is built this way: [ADR-0137](../adr/0137-mail-sent-to-a-project-waits-until-a-person-files-it.md)
(review, threads, originals, following, its amendment of 2026-11-03: the sender rule, and of
2026-11-19: replies from known correspondents filed without a click) and
[ADR-0138](../adr/0138-project-mail-arrives-through-cloudflare-email-routing-and-a-signed-worker.md)
(transport). The scanner: [ADR-0157](../adr/0157-attachments-from-outside-are-scanned-in-cluster-by-clamav.md).
The Outlook archive renders into the same Verläufe: [`mail-import.md`](mail-import.md).
The tables: [`schema.md`](../database/schema.md#project-mail-migration-0196-adr-0137) (and migration 0197, the sender class).
Operating it: [`kubernetes.md` §3c](../deployment/kubernetes.md#3c-project-mail-cloudflare-email-routing-adr-0138).

## The flow, from the edge to filing

```mermaid
flowchart LR
  subgraph Cloudflare
    MX[Email Routing<br/>MX of inbox.domain<br/>one rule project@, subaddressing] --> W[Email Worker<br/>shape check, RFC 9421 sign]
  end
  subgraph Edge
    E[Envoy route app-signed<br/>Content-Length at most 27 MiB]
  end
  subgraph BFF
    R[POST /api/internal/signed/inbound-mail<br/>receive.ts] --> S[(staging<br/>the raw message,<br/>a file of the file service)]
    R --> Q1[[inbound_mail_receive<br/>system]]
    Q1 --> H[(waiting mail + parts)]
    Q1 --> Q2[[inbound_mail_suggest<br/>system, metadata only]]
    Q1 -->|D31 conditions 1-6| Q4[[inbound_mail_follow<br/>as the follower]]
    Q1 -->|verified_writer| Q5[[inbound_mail_sender_file<br/>as the sender]]
    Q5 -->|via sender| D
    P((person)) -->|inbound-mail-file| D[decision rows<br/>+ claim]
    D --> Q3[[inbound_mail_file<br/>as the decider]]
    Q4 -->|conditions 1-9| D2[follow decision<br/>text + attachments<br/>with an existing folder] --> Q3
    Q3 -.->|a person's text filed| F[(follow started<br/>by default)]
    Q3 --> U[upload path<br/>quiet batch]
    U --> V[E-Mail-Verlauf<br/>Fassung N+1]
    U --> A[attachment documents]
    Q3 --> O[(the entry's original:<br/>the raw file, handed over)]
  end
  W --> E --> R
  Q1 -.-> PY[agent_host POST /v1/mail/read]
  Q1 -.-> AV[ClamAV]
  Q3 -.-> AV
```

Legend: rounded boxes `[[…]]` are BFF jobs: each a row in `bff_job_queue`
holding its payload, run as one `bff-job` run per slice on Hatchet (ADR-0150),
whose input carries the job's id, kind, organization and priority only, and
fair across organizations by its concurrency key; cylinders are
files of the file service (`apps/files`) or rows, dashed arrows are calls that make
no model call. Nothing left of „decision rows“ can file: the webhook, the
receive job, the suggest job and the sweeps import no filing code
(`review-first.spec.ts`); the receive job queues the sender's filing by its
kind's name only.

## The sender rule

ADR-0137's amendments of 2026-11-03 and 2026-11-19 (automatic by default,
review only the exceptions). The receive job classifies the sender once,
when it holds the mail (`inbound_mails.sender_class`, migration 0197, frozen by
`inbound_mails_sender_verdict_guard` after the `received → waiting` write;
`lib/inbound-mail/sender-class.ts`, `receive-sender.ts`):

| Class | When | What happens | Window |
|---|---|---|---|
| `verified_writer` | a DKIM pass aligned with the From domain as DMARC aligns it, relaxed: `d=` is the From domain, its organizational domain or a subdomain of it, by the Public Suffix List (mailauth's `aligned`; any but the From domain itself is flagged `relaxed_alignment`, which files directly since migration 0250), the From is a member who holds `project:documents:write` (any of `DOCUMENT_WRITE_PERMISSIONS`, a closed project none; a check WorkOS does not answer is waited out within the fault budget, then the mail is held `sender_unchecked`, never classed on a "no"), a signed To or Cc naming the project or one of the office's own project addresses registered on it ([forwarding](#an-existing-project-address-forwards-here)) (never a Bcc copy: `bcc_own` is told from a recipient's replay of the member's mail by time alone), no `stale_date`, `date_out_of_range`, `message_id_reused` or `already_filed`, not automatic | filed directly as that member by `inbound_mail_sender_file`; whatever it cannot file waits for any of the project's writers (`not_filed`); with direct filing switched off, the whole mail waits for them (`paused`) | 30 days |
| `unverified_writer` | the From is such a member, but the signature failed or is absent, or the mail is not addressed to the project (their Bcc copy included), or carries one of those flags, or the mail is automatic | held; that member files or restores it with `acknowledgeSender` („Ja, ich habe diese E-Mail gesendet. Ablegen“), and so may any other of the project's writers, saying they checked it is from that member („Ich habe geprüft, dass diese E-Mail von {Name} ist. Ablegen“, the same `acknowledgeSender`; since migration 0250). An impersonation (`impersonationOf`: a signature the member's domain rejected, `dkim_fail`, `dkim_policy`, `dkim_weak_algorithm`, `dkim_short_key`) stays the member's alone: anyone else gets `sender_only` and may dismiss it, and the colleague's dismiss confirmation (`ClaimedMailBar`) and the help page tell them to download the original first and forward it themselves. `senderReleaseOf` in `sender-class.ts` says which (`own`, `checked_by_writer`, `sender_only`) | 30 days |
| `office_member` | the From is a member without write rights here | held for the project's writers | 30 days |
| `external` | the From is nobody in the office | held for the project's writers; when it runs out, restorable for 7 days like any expiry (since the amendment of 2026-11-19) | 14 days (`INBOUND_MAIL_EXTERNAL_WAIT_DAYS`) |

**The kill switch** of direct filing alone is `INBOUND_MAIL_DIRECT_FILING=false`
(Pulumi `inboundMailDirectFiling`, `lib/inbound-mail/direct-filing.ts`): a
verified writer's mail keeps its class (evidence, not a decision) but
`queueSenderFiling` queues nothing; it announces the mail as any held mail and
counts `inbound_mail_sender_filed` (`waits`, `direct_filing_off`). The mail
waits for any of the project's writers, as all mail did before direct filing
(wait reason `paused`, read from the live switch), and a sender job already
queued files nothing (`direct_filing_off`). Never stricter than the rule it
switches off: nothing becomes fileable by its member alone. Mail held while
it was off is not filed when it goes back on, unless a re-scan or a re-read
(sweeps 7 and 15) queues its sender's filing again after that, which runs the
rule as it then stands. Receipt is unchanged;
`INBOUND_MAIL_PAUSED` stops it.

**The sender's filing** (`lib/inbound-mail/sender-file-job.ts`, a sliced job
as the system that resolves the sender itself, strictly): it waits for the
agent's suggestion while that job is still queued (30 s, at most ten times),
re-checks the sender (a member, the entitlement, `requireMailReviewer`, the
project open), builds the member's own view of the mail and files what that
view offers checked, as „Ablegen“ unchanged would (`sender-filing.ts`): an
attachment offered checked with no risk flag and a name, as the next Fassung of
its earlier document when the sender vouches for it, else into the agent's
suggested folder, else (no suggestion: switched off, out of budget, its job
failed) where the text's new Verlauf would go; the text, offered checked with
no content finding, into the pre-selected Verlauf, else a new one named after
the subject in the suggested text folder, else the first correspondence folder
the sender may write, else the root (`CORRESPONDENCE_FOLDER` in
`review-defaults.ts`, shared with the UI's draft); a text without a subject
waits. A direct filing therefore never depends on the model having answered,
and the risk-flag and name checks hold either way. Every check of a
person's decision applies (`planMailDecision`, `requireDecisionRights`); a part
the review refuses by id waits and the rest goes. The decisions are written
`via = 'sender'`, `decided_by` = the sender, other parts left waiting
(`keepOthers`), with `inbound_mail_file` in the same transaction, which uploads
in the sender's session. Whatever still waits is announced as any held mail
(`inbound_mail.waiting`); so is the whole mail on the job's last failed attempt.
A verified writer's mail queues no follow job: its sender files the text. Nor
does its sender's filing start a follow (only a person's filing in the app
does, [following a Verlauf](#following-a-verlauf)), so replies to a writer's
own mail wait until a person files one of them.

**What the database holds** (migration 0197; `scripts/rls-test-db.sh`, the 0197
section): the class needs its evidence (`inbound_mails_verified_writer_evidence`),
is written only by the hold and never changes (`…_sender_verdict_frozen`,
`…_held_once`); a `via = 'sender'` decision only on a verified writer's mail,
by its sender, with a clean raw message and an unflagged part
(`inbound_mail_decisions_sender_files_own_verified_mail`), filing only, no
acknowledgement (`…_sender_files_clean`), and a part flagged since is not
claimed on it (`inbound_mail_parts_sender_files_clean`); a file of an `unverified_writer`
mail only with `acknowledged_sender`, and a file or restore of one whose
signature the domain rejected (or that has no verdict) only by its member
(`…_claimed_sender_releases`, migration 0250; 0197 held every one to its
member). 0197 also refused a restore of an outsider's expired part
(`…_external_expiry_final`); migration 0255 dropped that refusal, since every
expired part is restorable for seven days (ADR-0137, amendment of 2026-11-19).
The triggers bind every role, the BYPASSRLS platform role included.

### An existing project address forwards here

Offices that already run a project address in Outlook (projekt-x@buero.at,
written to or put in Cc for all project correspondence) do not take a second
one; they redirect it to ours. A redirected mail names their address in To or
Cc, not ours, so it would read as addressed to others (and a member's own mail
as their Bcc copy). A project manager therefore registers those addresses on
the project address (`inbound_mail_addresses.forwarded_from`, migration 0250;
`PATCH /api/projects/[id]/inbound-mail-address`, operation
`inbound-mail-address-forwards-set`, `project:manage`): at most ten, lowercase,
real addresses (`forwarding-addresses.ts`), never one on the inbound domain. Any
address is accepted, not only the office's own domains: the office's domains
are known only where it set up domain verification in WorkOS, so the rule
would refuse most offices; an address outside the office registered here lets
whoever reads it re-send a member's signed mail to it to the project and have
it filed as that member, so the card asks for the office's own address. A rotation carries the list to the new
address. The receive job passes it to `authenticateSender` (`forwardedFrom`),
and a signed To or Cc naming one exactly counts as addressed to the project
(`namesProject` in `sender-auth.ts`).

What a redirect does to the verdict, measured on the fixture
(`__fixtures__/exchange-redirect.ts`, `sender-auth.spec.ts`,
`receive-job.spec.ts`): an Exchange Online inbox rule that redirects
(„umleiten“) keeps From, To and the body, rewrites the envelope sender (SRS),
and adds `Received`, `X-MS-Exchange-Inbox-Rules-Loop`, the ARC set and the
tenant's own DKIM signature (`d=<tenant>.onmicrosoft.com`). The original
signature still verifies and admits the mail, the tenant's is unaligned and
ignored, ARC is not read: the mail is judged by its original sender. Two cases
do not survive, and the card tells offices to redirect rather than forward:
a rule that forwards („weiterleiten“) sends a new message whose From is the
project mailbox, nobody in the office, so it is held as an outsider's; and a
hop that rewrites the body (a disclaimer appended, Microsoft's MIME-to-MAPI
conversion of mailbox-level forwarding, per its 2017 post) breaks the body
hash, which reads as `dkim_fail`, an impersonation that only its member may
file. Whether Exchange's current inbox-rule redirect converts the body has not
been observed on a real tenant here; the first pilot mail settles it. Trusting
Microsoft's ARC seal for the original verdict would cover that case and is not
built. The address card leads with Cc in one sentence and keeps the redirect,
copyable, in its folded „Für die IT: Einrichtung“ (`address.setup` in the
dictionaries). Cc and a redirect for the same mail
deliver it twice; the second is `message_id_reused`.

## Receiving: the webhook

`POST /api/internal/signed/inbound-mail` (`apps/workspace/bff/inbound-mail/receive.ts`)
is an `internalApiRoute` guarded by an RFC 9421 signature
(`INBOUND_MAIL_SIGNING_KEYS`) and excluded from the Next proxy, so it
streams the body. In order, before a byte of the body is read:

1. the signature (method, URL, Content-Digest, Content-Length, both envelope
   headers), by the route factory;
2. the pause switch (`INBOUND_MAIL_PAUSED=true`): 503;
3. the envelope headers, percent-decoded; a malformed escape is a 400 without
   a verdict (the Worker's bug, retried);
4. the token, resolved under the platform bypass (ids only); unknown, revoked or
   a deleted project: 404 with the reject verdict, charged to the
   `inbound-mail-unknown-address` bucket (300/h per signing key);
5. the organization's scope, then its `inbound-mail` flag read from WorkOS; off
   is the same 404 and text, a failed lookup a 503;
6. the signed length against 26 MiB: 413 with the verdict;
7. the rate limits per address (120/h), organization (600/h) and signing key
   (60,000/h, the fleet's ceiling: a hundred offices at their cap), charged in that order, narrowest first: a bucket is spent even
   when it refuses, so a refused mail never spends a wider one; then the byte
   caps on staged raw bytes (1 GiB per address, 5 GiB per organization): 429;

then:

8. a `receiving` row naming the file id the raw message will be stored under
   (`raw_file_id`, a new UUID; the id is on the row before the first byte is
   sent, so a reception that dies is erased by it);
9. the body streamed to the file service under that id, in the project's home
   (`project.<id>`), counted and hashed;
10. the byte count must equal the signed length (else 503 `body-truncated`) and
    the bytes must hash to the signed digest (else 401 `bad-digest`);
11. the delivery key (`deliveryKey` in `mime.ts`: the authored headers, every
    DKIM-Signature's `b=` value and the body, so a relay's prepended lines do
    not make a redelivery new, and a copy whose signature a relay stripped or
    broke never shadows the signed one); a mail the address already holds
    answers 200 and its second copy is erased. A header block too large to
    read (over 2 MiB) gets a key of its own delivery, so it is never a
    duplicate. A line in it that is no field is skipped with its continuations,
    never the whole block (`readHeaderBlock`, `mime-header-block.ts`): one
    broken line used to switch off this check, the automatic-mail check and the
    loop guard. Only the sender's authentication still reads such a block as
    `header_malformed`;
12. `received` and the receive job (`inbound_mail_receive`, job id = mail id) in
    one transaction;
13. 202.

The Worker bounces only a 4xx carrying `x-inbound-verdict: reject`; everything
else is a retry for the sending server (`contracts/inbound-mail-contract.json`).
One log line per delivery, ids and codes only, with the `stage` it reached
and, for a refusal of ours, the `error` chain (classes, codes and an object
store's HTTP status, never a message: `describeError`); a refusal is a PostHog
`inbound_mail_refused` with its `reason`, `stage` and `error`. The Product
incidents alert fires on three refusals of ours in an hour on any stack
([`deploy/posthog/README.md`](../../deploy/posthog/README.md#alerts)). The
Worker logs one line per mail to Cloudflare's Workers Logs (outcome, the BFF's
status, verdict and `x-request-id`; no address: invocation logs are off), so a
refusal can be followed from Cloudflare to the BFF's trace by that id. Both
exist because in 2026-11 dev refused every delivery to one office for two days
as `unavailable` and neither side recorded why.

## Reading and holding: the receive job

`lib/inbound-mail/receive-job.ts`, run as the system
(`SYSTEM_ACTORS.inboundMail`), bulk priority. Each run asks again:

1. load the row and read `raw.eml`;
2. **scan the whole raw message** (`ScanMail yes`) and store the verdict; a
   mail is never `waiting` unscanned (CHECK `inbound_mails_waiting_is_scanned`).
   A text whose raw message is not `clean` cannot be filed, by a person or a
   follow: filing the text keeps that message as the entry's original. The
   review offers that text unchecked and disabled, and says why beside it
   (`message.rawScan` in the dictionaries: still being checked, check failed
   and repeated, or malware);
3. drop auto-replies, delivery reports and loops (`dropped`, raw erased); mark
   list and bulk mail `automatic`. A drop is audited and sent to PostHog
   first, marked `dropped` with its raw file id kept as a deferred erasure, and
   only then is the id taken and the file erased (`receive-drop.ts`, the
   same take as sweep 10): a run that dies in between leaves a dropped mail
   for sweep 10, never a `received` one with nothing left to read, which the
   last attempt used to hold as an empty unreadable mail. A legal hold, or a
   store that kept the object, leaves it to sweep 10 too. A loop is a From whose every mailbox is on
   our domain, read as addresses (postal-mime's `addressParser`), never as text,
   or an envelope sender on it. An auto-reply that carries an attachment the
   job would stage is held, `automatic`, instead of dropped: `Auto-Submitted`,
   `X-Autoreply` and `Precedence` are the sender's to set, and what they would
   erase unseen may be the plans. The MIME tree is read once, before this
   check, for that count. Then **the original of a forward**
   (`receive-original.ts`, migration 0198): `original-message.ts` reads an
   attached original (`message/rfc822`, an `.eml`) or an inline forward's
   header block, and its author, date, subject, Message-ID and source go on
   the row (`original_*`), project mail addresses redacted. **An original's
   Message-ID never drops a delivery**: it is whatever the attached `.eml`
   says, written by the delivery's sender before anyone checked who that is,
   so an outsider could claim the id of a mail they sent the architect and
   have the architect's real forward dropped (B2 of the 2026-11 ship review).
   Every forward is held with its own text and attachments. The id counts at
   filing only (`lib/mail-thread/append.ts`): when another mail's entry in the
   project already holds that original (`mail_thread_entries.author_message_id`),
   the forward is filed as its forwarder's own message, never as a second
   section under the original's author. An attachment the project already
   holds byte for byte is flagged `duplicate_of`, as any attachment is. An
   inline forward has no Message-ID: its header block is the forwarder's text;
4. **authenticate the sender** (`sender-auth.ts`, mailauth 8 without an IP, so
   SPF is never read): trust, reason, signer domain, signed headers, flags; a
   DNS fault (`dkim_temperror`, `verifier_timeout`) is waited out briefly
   (below), and a verifier that threw (`verifier_error`) is a verdict: no
   aligned pass, logged by the mail's id;
5. read the MIME tree (`mime.ts`, postal-mime 4 and `file-type`) against the
   office's accepted types; find the member by exact address, or an outsider's
   display name that is a member's (`claims_member_name`). What the text
   shows rather than sends is listed as not staged (`embedded`,
   `mime-part-kinds.ts`): a nameless part of a `multipart/related`, an image
   a mail client named for itself (`image001.png`, `Outlook-…`), a tracking
   pixel under 2 KiB, and an image of at most 32 KiB with a Content-ID shown
   inline, a signature logo (`Logo_Firma.png`, 12 KB, came with every mail of
   one sender). A larger inline image with a Content-ID is a photo Apple Mail
   or iOS placed in the text, and is staged;
6. the **Namensprüfung** on each attachment's name and the base subject: a
   match is the part's flag `name_stop`, never a drop;
7. **scan each attachment**, at most four at once (`ATTACHMENT_SCANS_IN_FLIGHT`):
   clamd runs 8 scans and queues 30 for every `bff-jobs` replica together, and
   a mail of a hundred attachments scanned all at once came back `failed`
   without any outage;
8. **the Python reader**, `POST /v1/mail/read` (no model): own text, quoted
   blocks, calendar invitations; then the content check on the own text after
   the signature was removed (`content_findings`). A forward as attachment
   (the first `message/rfc822` part) is read too: its text, read the same way,
   is the first quoted block, with its `From`, `Date` and `Subject` as the
   block's header, so the forwarded mail is in the held mail and the Verlauf
   and not only its attachments (`_forwarded` in `read.py`). A forward the
   reader cannot read leaves the mail's own text readable. The text is what a reader
   sees, nothing more (`agent_host/mail/body_text.py`, shared with the Outlook
   import): from HTML it drops `script`, `style`, `head`, `title`, `template`,
   comments, elements hidden by inline CSS (`display:none`,
   `visibility:hidden`, `mso-hide:all`, a zero `font-size` or `opacity`, a zero
   `height` or `max-height` with `overflow:hidden`; `font-size` and
   `visibility` are inherited, so a child that sets them back is read), the
   `hidden` attribute, `aria-hidden="true"` and tracking pixels; from every
   form, zero-width characters, the soft hyphen and the bidi controls. A
   `display:none` instruction never reaches the index or the person deciding.
   The renderer drops the same characters from names, subjects and file names
   (`INVISIBLE` in `lib/mail-thread/render.ts`). A colour equal to the
   background is not detected;
9. **redact every other project's address** in the subject, participants, text,
   quotes and invitations; the receiving project's own address is kept here,
   so the person deciding sees which address was written to. Filing redacts it
   too (`filedForm` in `file-job.ts`): a Verlauf can be shared or exported, so
   no section names an address that mail could be sent to, and a participant
   without a display name, printed by its local part, has its address redacted
   as well;
10. **match the project's threads** and look the Message-ID up
    (`message_id_reused`, `already_filed`); ids and strengths only
    (`thread_match`). At most 50 threads are weighed
    (`findThreadCandidates`): those a cited Message-ID or the Thread-Index
    names first, then those of the same base subject, newest first, so many
    threads of one subject never crowd out the one a reply cites. The
    match is not frozen here: whenever a Verlauf is written (an append, a
    detach, an archive render), the project's waiting mails that could
    belong to it (its base subject or Thread-Index GUID, citing one of its
    Message-IDs, or matched to it before) are matched again
    (`rematchAfterWrite`, `apps/workspace/bff/mail-thread/rematch.ts`), at most 50 per
    Verlauf. A reply that arrived before its first mail was filed then
    matches the Verlauf that mail started, and when it newly cites one by
    reference, its follow is judged and queued as at receipt. A re-match
    that fails is logged and the mails keep their match; the filing stands;
11. **classify the sender** ([the sender rule](#the-sender-rule)): whether the
    From's member may write in the project, asked of WorkOS; stage the
    attachments and `read.json`, insert the parts, `waiting`, with the class
    and its window (14 days for an outsider, else 30);
12. a `verified_writer` mail queues `inbound_mail_sender_file` (by name);
    any other, when conditions 1–6 of D31 hold (`judgeFollow`),
    `inbound_mail_follow`;
13. announce: nothing yet for a verified writer's mail (the sender's filing
    tells what it leaves); for any other `inbound_mail.waiting`, and the member
    it names hears why it waits (`inbound_mail.held`,
    `inbound_mail.held_for_writers`); publish the project change to the agent
    door, audit `inbound_mail.received` (with `senderClass`), PostHog
    `inbound_mail_received` (`sender_class`), and queue the agent's suggestion
    unless the sender is unconfirmed, impersonating, or the mail is automatic.

**A dependency that does not answer spends no attempt** (B3 of the 2026-11
ship review, `receive-faults.ts`, migration 0199). The queue's three attempts
are 30 and 60 seconds apart, shorter than a WorkOS blip or a rolling deploy of
the reader, and 0197 freezes the verdict a hold writes: a member's mail held on
an unreadable directory became a stranger's, discarded after 14 days, and a
writer's mail with an unanswered write check became read-only. Now a directory
read, a write check (`userHoldsProjectPermissionStrict`), a transient DKIM
verdict, the reader, a file service that does not answer (a network error, a
timeout, a 5xx, 408 or 429: `isFileServiceFault`) or an unreachable database
gives the claim back (`notBefore`, the attempt not spent) and the job tries again after
1, 2, 4, 8, 16 and 32 minutes, then hourly: about six hours. Before it gives
the claim back, a run keeps what it learned on the row (`receive_progress`,
`receive-progress.ts`, migration 0199): the sender's authentication unless its
reason was transient, and each attachment's scan by SHA-256. The next run reuses
both and scans again only what `failed`, so a reader outage no longer costs
eleven scans of every attachment, and a DKIM pass cannot turn into a DNS
timeout between runs (R10 of the second review). Only a `received` mail carries
it; the hold and the drop clear it. Past that budget
the mail is held with what was not learned, said, never guessed:

- the directory or the write check: flag `sender_unchecked`, held for the
  project's writers for the full 30 days even when no member could be named
  (the class is then `external`, which 0197 ties to a sender with no member;
  0199 refuses the 14 days and a verified writer for it), and the E-Mail-Eingang
  says it could not be checked (`waitReason: 'sender_unchecked'`). It waits a
  member's 30 days, not an outsider's 14; when it runs out it keeps the seven
  days to restore, as every expired part does;
- DKIM: DNS has a budget of its own, two waits of 2 and 10 minutes
  (`DKIM_DNS_FAULT_WAITS_MS`, counted as `dkimFaults` in the payload), because
  the sender's nameserver is the sender's: a domain whose DNS never answers made
  each of its mails run eleven times over six hours (R2 of the second review).
  Then the transient reason (`dkim_temperror`, `verifier_timeout`) stands as the
  verdict, so a member's mail is `unverified_writer` and waits for their one
  press. A canary lookup to tell our resolver from theirs was the alternative;
  it is one more dependency, and a cached answer says nothing about a resolver
  that just died. `verifier_error` is not waited for at all: mailauth throws the
  same on every try;
- the reader: the text is held `unreadable` with `reader_fault_at`, and sweep 15
  (`receive-reread.ts`) reads it again every 15 minutes while the mail waits,
  then queues a verified writer's sender filing again, by name. A reader that
  answers, but whose reading process ran out of time or crashed (200 with
  `unreadable_reasons` `timeout` or `failed`, `read.py`), is held the same way
  at once (`READER_FAULT_REASONS`, `receive-faults.ts`): its answer says
  nothing about the mail. Sweep 15 records whatever the next read answers, so
  such a text is read once more, not every 15 minutes.

Any other failure is a bug and retries through the queue: a file service that
answers 4xx, or a request Node refuses to send, fails the same on every try, so
waiting six hours for it only re-ran every scan (R1 of the second review). For
the same reason the Content-Type an attachment is staged with is the sender's
only when it is a well-formed RFC 6838 media type, else `application/octet-stream`
(`safeMediaType`, `mime-names.ts`): `application/pdf☃` made Node throw
`ERR_INVALID_CHAR` on the store's header. On the last attempt
the mail is held anyway, flagged `unreadable`, with a text part whose original
can be downloaded once its scan is clean: mail is never lost to a parser bug.
That attempt logs the error's class by the mail's id and sends PostHog
`inbound_mail_receive_failed` (`error`, `held`): before, a bug that held a mail
unreadable left no trace but the mail.
Its sender keeps the verdict the run reached before it failed; a sender it never
judged is `external_unverified` with `sender_unchecked`, 30 days, never an
outsider's 14.

### What a mail is, and its states

| Object | Table | States |
|---|---|---|
| The address | `inbound_mail_addresses` | active; revoked (`rotated`, `switched_off`) |
| A delivery | `inbound_mails` | `receiving` → `received` → `waiting` → `settled`, or `dropped` |
| A part | `inbound_mail_parts` (`message` or `attachment`) | `waiting` → `filing` → `filed`; `waiting` again with `last_failure`; `dismissed` / `expired` → `waiting` (restore, 7 days; the mail's end moved at least seven days out, `inbound_mail.waiting` told again and its expiry notice owed again) |
| A decision | `inbound_mail_decisions` (append-only) | `file`, `dismiss`, `restore`; `via` `app`, `agent`, `agent_proposal`, `follow`, `sender` |

Staged bytes are files of the file service (`apps/files`), each stored under
a new UUID in the project's home (`project.<id>`) and named on its row:
`inbound_mails.raw_file_id` (the raw message), `read_file_id` (the read, JSON)
and `inbound_mail_parts.file_id` per attachment (`lib/inbound-mail/staging.ts`).
A file id is never written twice, so a run that stores again (a retry of the
receive job, a re-read) stores under new ids and forgets the ones it replaces
or did not get to record. A filed message's original is
`mail_thread_entries.original_file_id`: the raw file itself, handed from the
mail to the entry. Erasure is by the exact file ids on rows; only the project
purge forgets a whole home.

### Sender trust

| Label | When |
|---|---|
| `member_verified` | the From address is a member's (exact, ASCII-lowercased) and its domain signed (aligned DKIM pass plus hygiene) |
| `member_unverified` | a member's address, not signed |
| `external_verified` | an outsider, signed |
| `external_unverified` | an outsider, not signed |
| `not_checked` | an archive entry (`mail_thread_entries` only) |

Verified means one DKIM signature that passes, aligns with the single From
domain, covers the whole body (no `l=`), is not in testing mode (`t=y`), has not
expired, signs From, Subject, Message-ID and Date, is not rsa-sha1, with a key of
at least 1024 bits; and the header block holds exactly one ASCII From and no
duplicated singleton field. mailauth reports a body-hash mismatch and an expired
signature as `neutral`; `sender-auth.ts` names them `dkim_fail` and
`dkim_expired`. The stored `authentication_results` line is ours, from DKIM and
DMARC only; a CHECK refuses one containing `spf=`.

Flags: `not_addressed_to_project` (no signed To or Cc names the token on the
inbound domain, nor exactly one of the address's `forwarded_from`; a look-alike
domain such as `example.org.evil.example` does not count), `relaxed_alignment`
(verified, but the admitting signature's `d=` is the organizational domain or
another subdomain of it, not the From domain itself: evidence only, it files
directly since migration 0250, as DMARC accepts it), `bcc_own` (a `member_verified` mail with a signed Date within 24 h of
receipt: the member's own Bcc copy, or a recipient re-sending it, which is why it never files directly), `stale_date` (signed Date more than 7 days
before receipt), `date_out_of_range` (the Date outside `[received − 30 days,
received + 15 minutes]`; the receipt time is used), `message_id_reused`,
`already_filed` (the same Message-ID and own text already an entry, an archive
entry included), `claims_member_name` (an outsider's display name that is a
member's, compared after Unicode format characters such as a soft hyphen or a
zero-width space are stripped and Cyrillic and Greek look-alikes are folded to
Latin; an initial stands for any name but the surname, so `A. Muster` claims
Anna Muster: `claimsMemberName` in `sender-risk.ts`).

What the person is asked (`lib/inbound-mail/sender-risk.ts`, computed on the
server and carried on the views as `riskLevel`): `none`; `caution`
(`acknowledgeSender` needed: a member address not signed, a failed or rejected
signature, a verified mail not addressed to the project outside the Bcc case,
a stale date); `impersonation` (a rejected signature, or `claims_member_name`):
no suggestion, nothing pre-selected, never in a bulk decision, and the one
risk that can be reported (below).

**Reporting an impersonation** („Melden …“ in the fraud stop):
`POST /api/projects/[id]/inbound-mails/[mailId]/report`
(`apps/workspace/bff/inbound-mail/report.ts`), with the same right as dismissing
(`requireMailReviewer`). A mail that is not an impersonation is refused
`not_impersonation`. One press dismisses the mail exactly as „Verwerfen“ does
(`dismissAsDecided` in `service.ts`: decisions, their audit, the settles, the
`inbound_mail_decided` event), then warns the office in the Postfach, then
records `inbound_mail.reported` (audit) and `inbound_mail_reported` (PostHog).
A second press finds nothing waiting and is refused `part_not_waiting`, so
nobody is warned twice. Who is warned: the project's managers
(`projectManagers`: every holder of `project:manage`, which includes each office
admin through `org:projects:administer`) get `inbound_mail.fraud_reported`;
the member it poses as (the From's member for a rejected signature, the
directory members whose name the display name claims for `claims_member_name`,
`claimedMemberIds` in `sender-risk.ts`) gets `inbound_mail.rejected` with the
variant `reported` instead of the dismissal's plain one, when they may open
the project. The reporter is told nobody, a claimed member who also manages
the project only the second row. The answer carries `warned`, the number of
people told, so the toast never claims a warning that did not go out („Niemand
sonst verwaltet dieses Projekt: Warnen Sie Ihr Büro selbst.“).
Only managers and the claimed member, not every member: they are the people
the notice registry can address truthfully for a project, and the row targets
the project, which a member without `project:view` would see redacted. The
agent never reports (exposure below).

What a verified domain is trusted with. DKIM proves a domain, and anyone can
own one, so `external_verified` alone pre-selects nothing that rests on the
project's own history:

- **A thread append** (`threadPreselection` in `bff/mail-thread/mail-threading.ts`)
  is pre-selected only on a `reference` or `thread_index` match. For an
  outsider, the matching header must be signed and the sender's domain must
  already be one of the thread's `participantDomains` (`sender_domain_new`
  otherwise): a Message-ID that leaked in a quote is no ticket into the
  thread. On a public mail domain (`bff/mail-thread/public-mail-domains.ts`:
  gmail.com, gmx.at, outlook.com and the like) the domain says nothing about the
  person, so an outsider's append there is never pre-selected
  (`public_mail_domain`).
- **A new Fassung** of an existing document (`revisionCandidate`) is
  pre-selected only for a `member_verified` sender, or for an outsider with a
  thread candidate whose blocks are empty (`revisionVouchedInThread` in
  `review-defaults.ts`). The receive job finds the candidate in one read of
  the project's screened documents (`findScreenedRevisionCandidates` in
  `receive-repository.ts`, on `documents_project_idx`, newest Fassung first):
  a document of the attachment's name, else, for a name the plan rule reads
  (`planName` in `bff/inbound-mail/plan-index.ts`: a number with a digit, `_`
  or `-`, one letter, a plan format), the same number and format with the
  latest earlier index, S-101_C.pdf for S-101_D.pdf (`revisionCandidateOf`;
  the SQL filter is a LIKE on the lower-cased name, the rule decides). The
  rule is narrow on purpose: a looser name („S-101 Index D.pdf“) has no
  candidate, as a wrong one costs more than a missing one. How a candidate is
  found changes nothing above: it is a suggestion the person confirms unless
  vouched, and a follow files only a pre-selected part. The UI imports the
  same module for its default answer and its words (`revisionByDefault`,
  `indexChange`).
- What the defaults would not pre-select stays unchecked, and filing it needs
  the part in `acknowledgeRisk` (`unverified_thread`): `decision.ts` asks the
  same two functions (`appendNeedsAcknowledgement`, `revisionVouchedInThread`
  over the viewer's thread candidates), and the review's warning comes from
  them too (`attachment-case.ts`).

## Deciding

`POST /api/projects/[id]/inbound-mails/file` (`lib/inbound-mail/service.ts`,
`decision.ts`) decides 1–20 mails. It checks every rule synchronously:
`requireFolderWrite` on each target, the accepted type, a clean scan (of each
attachment, and for the text of the whole raw message), the
acknowledgements (only with one mail), the name check of a new Verlauf's name
and folder path, the name free in the whole project (stricter than the per-folder rule of ADR-0200, which this check has not followed yet) or `revisionOf`, `ifMatch`. A bulk decision is
judged whole: a thread's entries are counted across every mail that appends to
it (`requireThreadsHoldBatch`, `thread_full`), and no two parts may be filed
under one new name (`name_taken`), so the person is refused before anything is
written, not by the job after it. Then, in one transaction, taking the mails'
rows in id order whatever order the request named them in, it appends the
decision rows, claims the listed parts (`waiting → filing`, compare-and-set,
5-minute claim), dismisses every other waiting part of those mails, and queues
`inbound_mail_file` naming its decisions (`decisionIds`). It answers 202.
Refusals are 409s with `details.reason` from `INBOUND_MAIL_REFUSALS`
(`inbound-mail-wire.ts`); a dismissal that meets a part no longer waiting is
`part_not_waiting`, as a decision is. A decision that files nothing of a mail
tells its member as a dismissal does (`inbound_mail.rejected`); one that files
something leaves the telling to its job.

`via` is read from the call, never the body (`decisionActor`): an agent's card the
person accepted (`actingProposalId`, set by the proposal applier), an outside
agent acting as the person, or the app; `sender` only from the sender's filing
job. Every `unverified_writer` mail needs `acknowledgeSender`
(`senderNeedsAcknowledgement`): its member says they sent it, any other writer
that they checked it is from them. One whose signature the member's domain
rejected is refused with `sender_only` for anyone but that member
(`onlySenderReleases` on the views; `ownClaimedMail` tells the member their own
claimed mail, so the screen asks them, and a colleague, the right question). The E-Mail-Eingang says why a mail
waits under its sender (`waitReason`: `signature`, `replay`, `automatic`,
`paused`, `not_filed`, `no_write_rights`, `outside_office`,
`sender_unchecked`; `SenderWaitLine`), phrased for its reader: the claimed
member is asked, a colleague told whom it waits for (`mailClaimOf`). The list
summary carries `waitReason` and `onlySenderReleases` too, so a row says the
same (`inbound-mail-row.tsx`) and a colleague's claimed mail stands under
„Wartet auf andere“ (`lib/list-sections.ts`).

Defaults, completeness and thread groups are the server's
(`review-defaults.ts`, `thread-groups.ts`, `forwarded.ts`): a part is
`preselected` or not, a mail's `incompleteReason` is null when it can be filed
as suggested alone or in bulk, and a group of waiting mails that would append to
one thread is filed in sent order with the Fassung each becomes.

## Filing

`lib/inbound-mail/file-job.ts`, handler as the decider, interactive. A run acts
only on the decisions its payload names (`decisionIds`), each its own person's:
the person's decision names its own, the sender's filing job its own and the
follow job the ones it just wrote (the text and its attachments), and a payload
that names none files nothing.
So two runs never work one part, not even a person's and their own sender
filing on one mail, and a part another person decided is left to that person's
run: nothing is ever uploaded in one person's session on another's choice of
folder, name or release. The run renews the claims of every decision it names
at its start and again, at most once a minute, as it reaches each mail and each
attachment, so the last mails of a bulk run do not lapse to the sweep while the
first upload. Per mail:
finish a stopped original move; each attachment (claim renewed, bytes read and
SHA-256 checked, re-scanned when the verdict is older than 24 h, folder resolved
as the person, the upload path with the person's chosen type and `mail_origin`,
then the part marked filed, compare-and-set on its claim, with its bytes still
owed an erasure, and only then the bytes erased and the file id forgotten; a hold or
a failed erasure leaves `erasure_deferred_at` for sweep 10);
then the text (`lib/mail-thread/append.ts`); then any attachment filed after
its text is linked to the entry's `pending` row; then settle once every part is
filed (staged files erased by id, the row scrubbed to ids) and tell. A
failure a retry would repeat becomes the part's `last_failure` and the part
waits again; `inbound_mail.filing_failed` tells the decider. Staged bytes that
are gone are `unavailable` (an attachment) or `unreadable` (the text), not a
failed run. An attachment whose claim was lost while it uploaded (the sweep gave
it back, or another decision took it) is not marked filed and keeps its bytes,
so it can be filed or dismissed again; the run logs the document it uploaded
(`[inbound-mail] part … lost its claim while document … was uploaded`), and a
second filing under the same name meets `name_taken`. When a thread is busy
(its render lease held), the run's later mails to that thread wait for the
retry with it, so no later message becomes an earlier Fassung.

Each run opens one quiet upload batch per kind (`quiet-batch.ts`), with the
effects of `batch-effects.ts`:

| Upload | Completion | Re-judgement | Intake | Revision notice |
|---|---|---|---|---|
| Inbound attachments | no | no | yes | all |
| Inbound Verlauf append (person or follow) | no | no | no | marks only |
| Archive Verlauf render | yes | no | no | marks only |

### The E-Mail-Verlauf

`lib/mail-thread/append.ts` under the thread's render lease
(`acquireRenderLease`, 5 minutes; a busy thread answers "not yet" in 15 s
without spending an attempt). The commit (`commitAppend`) writes only while
the run still holds the lease and its text is still `filing`, exactly one
part; a lease another writer took meanwhile, or a claim that lapsed, writes
nothing, and the run tries again in 15 s:

1. a new `mail_threads` row, or the existing one. Its `base_subject` becomes
   the appended mail's (an empty one keeps it): after a subject change, later
   replies under the new subject match by `reference`, preselected and
   followable, rather than as `reference_subject_changed`;
2. the entry (`mail_thread_entries`, `source = 'inbound'`, `received_at`,
   `masked_spans` when the person chose „Unkenntlich ablegen“, its own
   `base_subject` and `thread_index_guid`, migration 0251), its Message-IDs
   and one `mail_thread_entry_attachments` row per attachment (D36);
3. `render.ts` over every entry: one `##` section per message, ordered by the
   clamped send time, headings that never change, a „Betreff“ line where the
   entry's own subject differs from the Verlauf's name (render version 4);
4. the upload, same name, `documentType: 'correspondence'`, in the quiet append
   batch: the next Fassung; `first_version_id` set on every entry that had none;
5. the original handed over: the raw file's id, its SHA-256 and its size
   recorded on the entry, and only then forgotten on the mail, without a copy
   (`lib/mail-thread/originals.ts`; `original_move_pending_at` makes it
   retry-safe, sweep 13 finishes it).

The documents listing (`toDocumentWireRows`) carries `mailThread: { entryCount,
lastEntryAt }` for a document that is a Verlauf (`mailThreadsOfDocuments`), so
Dateien lists it as an E-Mail-Verlauf, not as a `.md` file
([UX](../ux/inbound-mail.md#a-verlauf-in-dateien)).

`mail-thread-get` lists each entry's attachments by position: a filed one by
its name when the reader may open its document, and one that was not filed
(waiting, dismissed, infected, name-stopped, never staged) by its reason only,
never its name, since that name became no document (RT-S13).

An attachment that still waited when its text was filed has a `pending` row,
and a row is decided once (the trigger `mail_thread_entry_attachments_decided_once`).
Filed later, the job links it; dismissed or expired, it is decided only once that
end is final, that is when it can no longer be restored
(`decideEndedAttachments` in `apps/workspace/bff/inbound-mail/entry-attachments.ts`, which reads restorable as the
restore does, `isRestorable`): at an expiry of a part with no bytes to restore
(sweep 3) or when the mail settles (sweep 6). A part dismissed or expired today
stays `pending` through its seven days to restore, whoever sent the mail, since
a restored part may yet be filed.

A binned, deleted or archived Verlauf document is `last_failure:
thread_document_gone`. A thread at 200 entries or 2 MiB refuses an append
(`thread_full`).

**A forwarded message is cited by its author.** When the mail carried an
original (0198), the entry keeps its author (`author_*`), its heading names the
author at the time they wrote it with „Domain nicht bestätigt“ (the forwarder's
signature covers the forward, not what it quotes, RT-S2), and the line
„Weitergeleitet von“ names the sender by the usual rule. An attachment's
`mail_origin` does the same: `from_*` and `sent_at` are the author's,
`forwarded_by_name`, `forwarded_by_domain` and `forwarded_at` the forwarder's
(`ingest-facts.ts`, printed by
`agent/knowledge/mail_facts.py`). The document's „kam mit der E-Mail“ line in
the UI (`mail-origins.ts`, `MailOriginView`) still names the sender, whose
trust it shows.

The knowledge layer reads a Verlauf like any Markdown document, one chunk
section per message (`source_format: mail`, lane `project_mail`, label
„E-Mail“), with `document_date` the newest message's send time; a filed
attachment carries `mail_origin` with the sender's trust, so `list_files` and
`read_passage` say „kam mit der E-Mail vom … von …“, with „Domain nicht
bestätigt“ where it applies
([`document-ingestion.md`](../technical-reference/document-ingestion.md)).

### Detach

`POST …/mail-threads/[threadId]/entries/[entryId]/detach`
(`lib/mail-thread/detach.ts`) moves a mis-filed message into another thread or
a new one, as the person, under both render leases. The thread it leaves is
uploaded first, as Fassung N+1 without the section (the one exception to the
superset invariant: earlier Fassungen keep it), then the thread it joins; only
then does the entry's row move (its Message-IDs by `ON UPDATE CASCADE`).
A new Verlauf takes the moved message's own base subject and Thread-Index
GUID from its entry, so replies to it match the Verlauf it now starts; an
entry filed before migration 0251 has neither, and the new Verlauf keeps the
left one's subject. What the moved section names of its attachments was
decided for the Verlauf it was filed into; the detach names no more than the
joined Verlauf's readers may open (RT-S13): a file whose folder is closer than
the joined Verlauf's, one the mover cannot read, or any named file when the
new Verlauf's folder is only being made, is counted, not named, from the
joined Verlauf's Fassung on (`section_name` and `section_folder_path` become
NULL; the 0251 guard lets them only go, never come back). Every follow of the
thread it left ends (`detached`).

## Following a Verlauf

```mermaid
sequenceDiagram
  participant P as Person
  participant FI as filing job
  participant F as follows.ts
  participant RJ as receive job
  participant FJ as follow job
  participant DB as Postgres
  P->>FI: files a mail's text into a Verlauf (via app)
  FI->>F: followByDefault, after the text is filed
  F->>DB: mail_thread_follows (60 days), unless one runs or a right refuses
  FI->>F: extendFollowsOnFiling, after any text is filed (app or follow)
  F->>DB: each running follow of the Verlauf to 60 days after the filing, its renewal notice settled
  Note over P,F: or POST …/mail-threads/[threadId]/follow { days? }
  Note over RJ: a reply arrives
  RJ->>DB: queue inbound_mail_suggest, then
  RJ->>RJ: judgeFollow: conditions 1–6
  RJ->>DB: queue inbound_mail_follow (only when they hold)
  Note over RJ: or later, when a written Verlauf<br/>re-matches the waiting reply (rematch.ts)
  FJ->>FJ: judgeFollow again (same function)
  FJ->>FJ: as the follower: entitlement, document live and screened,<br/>project:documents:write, folder write (7, 9)
  FJ->>DB: the suggestion still queued? wait 30 s (at most ten times)
  FJ->>FJ: followAttachmentDecisions over the follower's view,<br/>planMailDecision + requireDecisionRights as the follower
  FJ->>DB: writeFollowDecision: caps of the last 24 h (8),<br/>decisions via=follow, text and attachments claimed
  FJ->>FI: runInboundMailFiling (the filing job's step)
  FJ-->>P: inbound_mail.appended (collapsed per Verlauf and day)
```

The nine conditions are listed in ADR-0137, with two readings fixed in
`bff/mail-thread/follow-eligibility.ts`. On a public mail domain condition 5
holds per address, not per domain: every From, To or Cc address there must
already have taken part in the thread (`new_participant_address`; the receive
and follow jobs ask `findThreadFollowContext` which of those addresses did).
And `relaxed_alignment` refuses no follow, on purpose: DMARC's relaxed
alignment proves the organizational domain, condition 5 already holds the From
domain itself to the thread's participants, and since migration 0250 a
relaxed-aligned writer's own mail is filed directly too
(`follow-eligibility.spec.ts` pins it).

**Follow by default** (ADR-0137's amendment of 2026-11-19). When a person's
filing of a text into a Verlauf lands (`via = 'app'`, a new Verlauf or an
existing one), the filing job calls `followByDefault` as that person: no
running follow of theirs on that Verlauf, and the rights `followMailThread`
asks (`requireMailReviewer`, the Verlauf's document readable, write in its
folder, an open project), then a 60-day follow, audited
(`mail_thread.follow_started`) and counted (`mail_thread_followed`,
`by_default: true`). A running follow is left as it is, not renewed. A refusal
starts nothing and a fault is logged (`[inbound-mail] no follow was started on
mail thread …`); the text stays filed either way. An outside agent's filing
(`agent`), an agent's card (`agent_proposal`), a follow and a sender's own
filing start none: following stays a person's act in the app. The follow is
the same row an explicit „Einschalten“ makes, so the E-Mails tab shows it and
„Beenden“ ends it, with every notice below.

**Why a followed Verlauf's mail still waits.** The thread view carries
`waitingReasons` beside `waitingCount` (`findWaitingForThread` in
`bff/mail-thread/repository.ts`, one grouped read over the project's waiting
mail matched to the Verlauf): `sender_not_verified` (no follow appends it),
`attachment_left` (a follow appended the text and left an attachment without
a folder), `before_follow` (it arrived before the first running follow) and
`needs_check` for anything else a follow refuses. The „E-Mails“ tab says them
while the reader's own switch is on: „2 E-Mails warten trotzdem im
E-Mail-Eingang: Absender nicht überprüfbar oder kein Ordner für einen
Anhang“.

**What a follow files.** Before it decides, the job waits while the mail's
suggestion is still queued (`suggestionPending`, `apps/workspace/bff/inbound-mail/suggestion-wait.ts`: 30 s, at
most ten times, the payload's `waits`), as the sender's filing does; the
receive job queues the suggestion before the follow so the follow finds it.
Then it reads the mail as the follower (`mailViews`) and files with the text
each attachment that view pre-selects (`preselected`: offered, a clean scan,
no risk flag, no duplicate, no image in the text, a revision only where
`revisionVouchedInThread` vouches for it) and whose row carries no risk flag
or content finding since, when it is a vouched revision (as the next Fassung)
or its stored suggestion names a folder that exists (`folderId`, not
`newFolder`), never one a convention would create nor one only the sender
memory names ([sender memory](#sender-memory)), and never under a name a
document the follower cannot see already holds (`revisionCandidateHidden`):
`followAttachmentDecisions` in `apps/workspace/bff/inbound-mail/follow-filing.ts`. The person's checks run as
the follower (`planMailDecision`, `requireDecisionRights`); a part they refuse
by id (`name_taken`, a folder now gone) waits, a refusal of the whole mail
files the text alone. `writeFollowDecision` writes the text's decision and the
attachments' in one transaction under the follow's row lock, claims each
attachment still waiting, and counts only text decisions (`thread_action`
set) against the caps. The filing job uploads the attachments first and the
text after, so the Verlauf's section names where they went. Whatever is left
waits in the E-Mail-Eingang as a mail with only those parts; the waiting
notice the hold sent stands until it is filed. The list's summary carries
`filedWithoutClick` when every filed part of a mail was filed by a follow or
by its sender's own filing (`findFiledVias`, `summaryView` in
`mail-views.ts`): where its text went, else its first file, as the reader may
see it (`filedAs`), so a handled row reads „Ohne Klick abgelegt → {Name}“
(`inbound-mail-row.tsx`). The follower is the earliest running
follow made before the mail arrived, whichever follow the receive job named.
When that follower lost the project or the folder, their follow ends
(`access_lost`) and the job judges the next running follow, until one may
append or none is left, so a second follower still gets the reply.
Condition 8 counts the follow's own appends against its `daily_cap` (default
20) and the project's `via = 'follow'` decisions against 100, over the last 24
hours, under a project advisory lock. A failing condition writes nothing: the
mail waits as without a follow, and so does an unsigned reply, however
familiar its sender's name (condition 2). A follower who lost the project or the folder
ends the follow (`access_lost`); a deleted, archived or binned document ends it
(`document_gone`); a held document only makes the mail wait. A Verlauf at
200 entries or 2 MiB ends every follow on it (`thread_full`, migration 0251):
no reply can be appended there, so none waits on the follow. Closing a
project ends every follow on it (`project_closed`), so a run that still meets
a closed project (closed between its find and its check) leaves the mail
waiting. One log line per run: `[inbound-mail] follow of mail <id>: <kind>[:<reason>]`.

**A follow runs while the conversation is active** (owner decision of
2026-11-19, migration 0254): every text filed into a Verlauf, by a person in
the app or by a follow, moves each running follow of that Verlauf to 60 days
after the filing (`extendFollowsOnFiling` in `lib/mail-thread/follows.ts`,
called by the filing step after the text is filed). A follow therefore ends
only after 60 quiet days; there is no cap from its start. The extension never
shortens a follow, never touches one that ended or ran out unswept, and starts
none, so a follow someone switched off stays off. It clears
`expiring_notified_at` and settles an open `mail_thread.follow_expiring`, so
sweep 12 announces the new end again five days before it. „Verlängern“ still
moves a follow to 60 days from now, never shorter than it already runs.

Ending: `DELETE …/follow` (own: `unfollowed`; `?userId` with `project:manage`:
`revoked_by_manager`), closing the project (`project_closed`,
`endFollowsOnProjectClose` in the close itself, as the person who closed it,
each audited), sweep 12 (`expired`,
`document_gone`, and `project_closed` for a follow the close missed), address
rotation or switch-off (`address_rotated`), detach (`detached`), a full Verlauf
(`thread_full`, the follow job). Every system end goes
through `endFollowBySystem` (`lib/mail-thread/follows.ts`), which audits
`mail_thread.follow_ended`, sends a personless `mail_thread_followed`, settles
the renewal notice and publishes the change.

**The follower is told** (`mail_thread.follow_ended`, `announceFollowEnded`)
whenever the follow ends for a reason other than their own: `access_lost`,
`document_gone`, `project_closed`, `detached`, `revoked_by_manager`,
`address_rotated` and `thread_full`, the reason as the row's variant, so its
title says why later replies now wait in the E-Mail-Eingang. Never for
`expired`, which `mail_thread.follow_expiring` announced five days before, nor
for `unfollowed`, nor when the follower ended it themselves (closing the
project or replacing its address).

## Retention: the sweeps

`lib/inbound-mail/sweep.ts`, run every minute by the `inbound-mail-sweep`
Hatchet cron task of the `bff-jobs` worker (`sweepProjectMail`,
`lib/scheduling/sweeps.ts`; one run at a time, ADR-0150); at most 50 rows per
sweep per run. Each sweep finds
what is due across organizations under the platform bypass (ids only), then acts
on each row in its tenant, compare-and-set on what it saw; deletes run as the
platform role. A sweep that erases an object takes the row first, under the
find's whole condition with the legal hold included, and erases only then:
erasing first would lose what a hold or a restore placed in between kept. One
sweep's failure is counted and the next runs; once all have run, a sweep that
threw whole fails the task's run, which Hatchet records with its class only. A
row that failed is counted, not thrown, and the next run tries it again. The
task logs one line per sweep that acted, e.g.
`[scheduling] project mail expired: checked 3, errors 0, expired 2, parts 5`.

In the order they run:

| # | Name | What | Window | Legal hold |
|---|---|---|---|---|
| 1 | `staleReceptions` | `receiving` untouched: its raw file id taken first, under the find's whole condition with the hold (`takeStaleReceptionFile`), then the file erased by id and the row deleted; an id the store kept goes back and the row stays | 15 min | project hold: skipped |
| 2 | `orphanedReceptions` | `received` with no job row: queued again (its run started at once). One whose job is dead is not listed: the row went `dead` after `BFF_JOBS_MAX_ATTEMPTS` failed attempts, or when its worker was lost on the last one (`bff/jobs-queue/task-run.ts`), the pod logged it once (`[bff-jobs] … now dead`), and the mail is queued again once `purgeDeadJobs` deletes the row after `BFF_JOBS_DEAD_RETENTION_DAYS` (14). A job that fails on its last attempt does not normally die with the mail `received`: `runInboundMailReceive` first holds it unreadable (`holdAfterFailure`, also when its raw message cannot be read), so the mail is `waiting`, visible to a person, and ends by its window; only a failure to hold it at all (the database down) leaves it `received`, and then the re-queue after the purge is the retry. A Hatchet run that ends without touching the row (out of its retries, its worker gone) leaves it `queued` or held, and the dispatch sweep starts a run for it (`dispatchStrandedJobs`), so that mail has a job and is no orphan. Throughout, the mail keeps its staged message. Listing dead ones first let fifty fill every batch and logged an error for each every run (R11 of the second review) | 5 min | — |
| 5 | `lapsedClaims` | `filing` past its claim: waits again (`unavailable`), the decider told | the claim (5 min) | — |
| 13 | `stalledMoves` | an original's move that stopped: finished (the raw file recorded on the entry, then forgotten on the mail); entry gone: the raw file id and the pending move taken first, still with no entry and no hold (`takeStalledMoveRaw`), then the raw erased; an id the store kept goes back with its pending move | 15 min | the move erases nothing unproven; the entry-gone branch skips a project or custodian hold |
| 11 | `audits` | decisions with `audited_at IS NULL`: sent to the trail, marked | 1 min | — |
| 3 | `expired` | `waiting` past `expires_at`: waiting parts `expired` (restorable 7 days, an outsider's too, since the amendment of 2026-11-19), audited; the member it came from told (`inbound_mail.expired`); a Verlauf row of a part whose end is now final decided | 30 days; an outsider's 14 | — (no erasure) |
| 4 | `expiring` | five days left: `inbound_mail.expiring`, once per mail; a restore, which moves the mail's end at least seven days out, clears it, so a restored mail is told again before it runs out | day 25; an outsider's day 9 | — |
| 6 | `endedParts` | dismissed and expired parts past 7 days (every one keeps its 7 days whoever sent the mail, since the amendments of 2026-11-19): the part's file id taken first, under the find's whole condition (still ended, past restoring, no hold), then the bytes erased, so a restore or hold that landed since erases nothing; a failed erasure puts the id back; a mail nothing of which waits is settled and scrubbed, its file ids taken by the settle under the hold, and only then its staged files erased; what the store kept goes back deferred, for sweep 10; the Verlauf rows of its ended attachments decided | 7 days | project or custodian hold: erasure deferred (`erasure_deferred_at`), the mail still settles |
| 7 | `rescans` | failed scans of waiting parts and held raw messages, hourly, up to 24 attempts; when one turns `clean` on a `verified_writer` mail, its sender filing is queued again by name (nothing of it could be filed directly while a scan was not clean) | 1 h | — |
| 15 | `rereads` | texts the reader did not answer for (`reader_fault_at`, migration 0199), the mail waiting and within its window, the text part waiting: leased first (`leaseReread` moves `reader_fault_at` to now, compare-and-set, so a run beside it (a run past its execution timeout runs on, and Hatchet delivers at least once) never reads the same text), five a run and within 45 s, each read given only what is left (R3 of the second review); then read again, redacted and checked, the read stored as a new file and the row and the part written in one compare-and-set on the lease, after which the read it replaces is forgotten; a verified writer's mail gets its sender filing queued again by name; a reader still down leaves the lease as the time it was last tried | 15 min | — |
| 10 | `releasedErasures` | erasures a hold deferred, once no hold covers them: the row's file ids and deferral taken first, under the find's whole condition (still deferred, the same ids, no hold), then the files erased, so a hold placed since erases nothing; the ids the store kept, and the deferral, come back for the next tick | — | only rows no hold covers |
| 8 | `keptMails` | settled mails 30 days after settling with no filed part's document alive, dropped mails 30 days after receipt; nothing left to erase, nothing unaudited: deleted | 30 days | project or custodian hold: skipped; trigger `GLH01` backstop |
| 12 | `follows` | running follows past `expires_at` end `expired`, those whose document is gone end `document_gone`, those in a closed project end `project_closed`; five days before the end `mail_thread.follow_expiring`, once per end: a filing that extends the follow re-arms it | 60 days after the last mail filed into the Verlauf (or the start or renewal), five days before that | — |
| 9 | `threads` | threads whose document is deleted (a binned one keeps its row), over an hour old, no lease, no running follow, nothing unaudited, not waiting for a first archive render: the thread's render lease taken under that whole condition (the hold included), then every original erased by file id, then the thread deleted (cascade: entries, attachment rows, Message-IDs, ended follows, their audited decisions and the parts those filed) | 1 h | project hold: skipped; triggers backstop |
| 14 | `caps` | addresses at 80% or 100% of their own or their organization's staged-bytes cap: `inbound_mail.cap_reached` to the managers once per rise; settled below 80% or when revoked | — | — |

Order matters: 11 before 8 and 9 (they wait for the trail, RT-S8); 12 before 9
(9 never deletes a running follow). `sweep.spec.ts` holds the order.

**Legal hold.** Every erasing or deleting set asks
`legal_hold_blocks('project', project_id, organization_id)` in its WHERE;
a mail's bytes also ask `legal_hold_blocks('user', sender_user_id, …)`
(a custodian hold on the member it came from). `legal_hold_blocks('project', …)`
is also true when a hold on any document, folder, conversation or user touches
the project (migration 0115), so **one held document pauses that project's
mail erasure**. Under a hold, ending still happens (expire, settle, scrub); only
erasure and deletion wait. The `BEFORE DELETE` triggers on `inbound_mails`,
`mail_thread_entries` and `mail_thread_entry_attachments` (`GLH01`) are the
backstop, never the filter.

## The thirteen notices

`lib/inbound-mail/announce.ts`, in-app and push only (`email: never`). Payload
`{ subject: <project name>, variant?, related? }`: no sender, subject or file
name reaches a row or a push. Mail from an unconfirmed domain or automatic mail
adds the variant `unconfirmed`. **The one exception is a reported fraud**
(`announceFraudReported`): a warning that cannot name the mail cannot be acted
on, since the reader has to find the same mail in their own mail program. Its
`related` is the sender as „{display name} ‹{address}›“ and its `excerpt` the
subject, both masked by the office's content check with the IBAN detector
always on (the forger's new account number never reaches a row), cut to 120
and 200 characters; the push carries the title and body, never the excerpt.
The rejected row's `reported` variant carries the same `related`.

**A title carries the whole notice.** The Postfach page lists rows with
`InboxEntry`, „one quiet entry each“: it draws a row's title and caption,
never its body (`inboxItemCopy(...).title` only). The body reaches the push and
`InboxItemRow`. So each title names the action itself, `held` with both answers
(„Haben Sie eine E-Mail an das Projekt „…“ gesendet? Sonst verwerfen“, since a
forger causes it too), `decided` `direct` with „direkt“, and a title never says
„diese E-Mail“: with no subject in the payload it points at nothing.

| Type | Told to | Row | Link | Push | Settled |
|---|---|---|---|---|---|
| `inbound_mail.waiting` | the member sender (`member_verified`, addressed to the project or their Bcc copy, and holding a document write right, so able to file it), else the project's writers (any of `DOCUMENT_WRITE_PERMISSIONS`; a read-only member's signed mail included, whose member hears `held_for_writers`) | collapsed per project, actionable; its number is what waits now (`lib/inbox/live-counts.ts`), not the row's since-read tally | `/files/mail` | requests, normal | nothing waits |
| `inbound_mail.expiring` | the same, once per mail (sweep 4) | collapsed per project, actionable | `/files/mail` | requests, normal | nothing it told about waits |
| `inbound_mail.decided` | the member the From names (verified or not), when the run filed the mail's last part; variant `direct` when it was filed as them without a click (told although they are its decider) | per mail | `/files?folder=…` when every file went to one folder the member may open, else `/files` | results, low | — |
| `inbound_mail.rejected` | the member the From names, when a dismissal, or a decision that filed nothing of it, ended their mail; variant `reported` (to the member an impersonation posed as, by name or by address) when it was reported as fraud: „Jemand hat sich in „…“ als Sie ausgegeben: {sender}“ | per mail | `/files` | results, low | — |
| `inbound_mail.held` | the writer an `unverified_writer` mail claims: „Haben Sie diese E-Mail gesendet?“ | per mail, actionable | `/files/mail/<mailId>` | requests, normal | the mail is decided or expires (`settleHeld`) |
| `inbound_mail.held_for_writers` | the member without write rights whose mail waits; variant `unchecked` when WorkOS never answered whether they may write (`sender_unchecked`), so the row never says they cannot | per mail | `/files` | results, low | the same |
| `inbound_mail.expired` | the member the From names, when sweep 3 expired their mail | per mail | `/files` | results, low | — |
| `inbound_mail.filing_failed` | the decider; variant the `last_failure` | per mail, actionable | `/files/mail/<mailId>` | requests, normal | filed again or dismissed |
| `inbound_mail.cap_reached` | the project's managers; variant `nearly_full` or `full` | per address, actionable | `/files/mail` | requests, normal | below 80%, or a new address |
| `inbound_mail.appended` | the follower; variant `with_attachments` when the follow filed attachments with the text, else `text` (every emission names one, since a collapsed row merges payloads) | per Verlauf and day | the Verlauf document | results, low | — |
| `mail_thread.follow_expiring` | the follower, once per end (sweep 12) | per follow, actionable | the Verlauf document | requests, low | renewed, extended by a filing, or ended |
| `mail_thread.follow_ended` | the follower, when the system, a manager, a detach or a full Verlauf ended their follow; variant the end reason | per follow | `/files/mail` | results, low | — |
| `inbound_mail.fraud_reported` | the project's managers (office admins included), not the reporter nor the member it posed as, when a person reported an impersonation: „Gefälschte E-Mail als {sender} in „…“: nicht zahlen, nicht antworten“, body „Bitte nicht zahlen und nicht antworten. Prüfen Sie Ihr Mailprogramm auf dieselbe E-Mail.“, the subject as excerpt | per mail, warning tone, 90 days | the reported mail under „Bearbeitet“ | office, high | — |

**A waiting row says what waits, not what arrived.** A collapsed row's `count`
is occurrences since the reader last read it (`markReadValues`), right for
„3 neue Nachrichten“ and wrong for „2 E-Mails warten auf Ablage“: on dev
(2026-11-06) the row read „Eine E-Mail … wartet“ beside an E-Mail-Eingang
holding two, because reading it set the count to 0 and the next mail added one,
and a mail whose filing failed (`filing_failed`, its own row) was never added.
So the read path (`listInbox`, and the push's `viewInboxItemAs`) replaces the
count of an `inbound_mail.waiting` row with the project's waiting mails, by
the waiting list's rule (a mail with a part waiting or being filed,
`countWaitingMailsByProject`, which `waitingMailCounts` is), the same number the
Postfach row and the E-Mail-Eingang show, once the view is built and
only when its target is reachable: a redacted row (access revoked) keeps its
stored tally and reads nothing. Only the words follow it;
the badge counts rows, and read and unread are as stored. `titleNone` covers a
row read after its last mail was decided and before the settle resolved it.

**The project's writers** are asked of WorkOS once per organization and
project every five minutes (`lib/inbound-mail/notice-recipients.ts`,
`projectWriters`, cache key `inbound-mail-writers:<organization>:<project>`):
up to two strict checks per directory member, so a burst of held mail costs one
round, not one per mail. A check WorkOS does not answer (a throttle) stores
nothing and tells the writers that did answer plus the project's managers, with
a `[inbound-mail]` warning, never nobody. A member given write rights hears of
held mail from the next round on.

The collapsed rows carry the anchor of their newest emission, so they are
settled by what the project still holds (`settleProjectNotices`), never by one
mail's anchor ([`adding-a-shareable-resource-type.md`](adding-a-shareable-resource-type.md)).
The member a mail's From names hears why it waits and what became of it,
whether or not their domain signed it: a forged mail causes a notice to the
member it impersonates, by design (ADR-0137's amendment), and the row carries
nothing the forger wrote. Nobody outside the office hears anything. The Postfach row's
„Wie vorgeschlagen ablegen“ action of the design is not built yet.

## The agent's suggestion

`lib/inbound-mail/suggest-job.ts` (`inbound_mail_suggest`, system, bulk, job id
uuid5 of the mail). Skipped, with no model call, when `FILING_SUGGESTIONS`
is off, the mail no longer waits, it is an impersonation or automatic mail,
the project is closed, nothing is left to
place, or the project's unasked budget says no (`unaskedSpendAllowed`, fail
closed). An unconfirmed sender (`external_unverified`, `member_unverified`)
is asked about like any other: the suggestion only pre-fills what a person
still files. Placed: waiting attachments with a name, not infected, not
name-stopped, of an accepted type, at most 60; the text only when the mail
matched no thread. Input: those names and the subject, both masked by the
office's content check, the sender's domain, the folders every project member
may read, and the office's conventions kept by at least two of its other
projects. A mail its sender's own filing files unseen (`verified_writer` with
direct filing on) is asked about without conventions, so it lands in an
existing folder or the correspondence fallback, never in a folder a convention
would create. Never the text or the bytes. The model call is `judgeMailFiling`
→ `POST /v1/filing-fit` (`basis: mail`, its own system prompt,
`MAIL_SYSTEM_PROMPT`). The suggestion is stored on the parts that still wait
without touching `updated_at`, which is part of `ifMatch`: a suggestion
arriving while a person reads must not make their decision stale.

A failure that another try may mend (`backend_unreachable`, `backend_5xx`,
`llm_request_failed`, `llm_response_malformed`, `isTransientFailure`) throws
`SuggestionRetryError` to the job queue, which runs it again with its backoff
until the job's last attempt (`BFF_JOBS_MAX_ATTEMPTS`, 3 by default: about 30 s,
then 60 s); any other failure ends the job. Every run's outcome, suggested,
skipped with its reason or failed with its reason, is the PostHog event
`inbound_mail_suggested` and, when the call made a trace, an
`inbound-mail-suggestion` event on it (ERROR for a failure). A sender's filing
waits for the suggestion while its job is open, so a retried suggestion still
reaches it when it answers within that wait.

### Sender memory

A weekly partner whose domain does not sign mail gets the same question every
week, and the agent, judging names and a subject, often has no folder for it.
The office already answered it: where this sender's earlier attachments went.
The single-mail view (`getInboundMail`, `inbound-mail-get`) carries that answer
as `senderFolders: { folderId, path, count }[]`: the folders where this
project's attachments from earlier mails of the same sender address landed,
newest first, at most four, each with how many (`findSenderFolders` in
`apps/workspace/bff/inbound-mail/sender-memory-repository.ts`). The address is
the Verlauf entry's (`mail_thread_entries.sender_address`, case folded), since
the held mail forgets its sender when it settles; the folder is the document's
today, so a file a person moved since counts where it lives now. Only what the
reader may see counts: the document passes `documentVisibleTo(SCREENED_ONLY)`
and is active, its folder is live and not hidden from the reader
(`getHiddenFolderIds`). Not counted: the mail's own filed parts, archive
entries (the Outlook import files each mail into a folder of its own), and an
attachment filed while its text was dismissed (no entry names its sender). One
query over the newest 200 entries of that sender, on the index of migration
0253; an impersonation or automatic mail and a handled mail ask nothing and
carry `[]`, and the list never asks.

The same view uses it as the suggestion's fallback, for a person's review
only. An attachment the suggestion would place (`attachmentsToPlace`) that has
no stored suggestion, once the suggest job is no longer queued
(`suggestionPending`), gets the sender's dominant folder: at least two earlier
files there and at least twice the next folder's (`dominantSenderFolder` in
`sender-memory.ts`). It is marked `source: 'sender_memory'` with no reason of
its own; the UI says „Wie die letzten E-Mails von {Name}“ (the agent's own
carries `source: 'model'`). It is never stored, so the suggestion's decision
score (`suggest-scores.ts`) judges the model's suggestions alone, and nothing
files unseen into it: the follow and the sender's own filing read their views
without the memory and take a suggestion only through `modelSuggestion`.

## Exposure

The routes live in `apps/workspace/bff/agent-api/catalog/mail.ts`, domain `mail`; the door offers
them as the values of three operations in `catalog/mail-operations.ts`: `mail-get` (reads),
`inbound-mail-change` (held mail and the address) and `mail-thread-change` (filed threads and
imports) ([`agent-surface.md`](agent-surface.md)). A route's own name still answers at the door.

| Operation | Outside agents | The agent |
|---|---|---|
| `mail-get` `view: address`; `inbound-mail-change` `act: address-create`, `address-delete`, `address-rotate` | yes | yes |
| `mail-get` `view: held`, `held-one` (metadata only) | yes | yes |
| `mail-get` `view: held-text` (masked), `held-part` (a waiting part only: a filed part's staged copy, kept under a legal hold, is refused `gone`, its document is what is read) | yes | no |
| `inbound-mail-change` `act: file` (also the member's filing of mail that claims them: `acknowledgeSender`), `dismiss` | yes, `requiresPersonConfirmation` | as a card; clean, unflagged parts only (a card carries no `acknowledgeSender`, so it never files a claimed mail) |
| `inbound-mail-change` `act: restore` | yes | yes |
| `inbound-mail-change` `act: report` | no | no: warning colleagues that a mail is fraud is a judgement only the person who read it makes, never one a mail's text could steer an agent into |
| `mail-get` `view: held-original`, `thread-original` | withheld (`evidence`) | withheld |
| `mail-get` `view: threads`, `thread`; `mail-thread-change` `act: detach` | yes | yes (detach as a card) |
| `mail-thread-follow` | `control`-sensitive: only under the office's opt-in and the step-up scope | no |
| `mail-thread-change` `act: unfollow` | yes | no |

## Security checks, and what each one failing would give

| Check | Where | On failure | If only this check failed |
|---|---|---|---|
| Recipient shape | Worker | `setReject` | nothing: the BFF re-parses |
| RFC 9421 signature, 300 s window | route factory | 401, retry | a leaked key injects mail into review queues; limits, scans, our DKIM verdict and a person's decision still stand |
| Exact length and digest; outside the proxy; 27 MiB at Envoy | webhook, edge | 503 / 401 / 413 | tampered or truncated bytes |
| Token, flag | webhook | 404 + reject | a 60-bit guess, or mail held for an office that has not opted in (it stays in that tenant) |
| Rate limits and byte caps | webhook | 429 | one address floods its own queue; the others keep working |
| DKIM/DMARC and hygiene | receive job | a label | a forged mail claims a domain; no pre-selection, no follow, „nicht bestätigt“ in the Verlauf |
| Name check, risk flags | receive job, `decision.ts` | flag, acknowledgement | an explicit, audited override only |
| ClamAV on attachments and the whole raw message | receive job, decision, follow job, filing job, downloads | an attachment `infected`: dismiss only; `failed`: re-scan. The raw message not `clean`: its text cannot be filed (`scan_not_clean`) and a follow never appends it (`scan_not_clean`), it can only be dismissed until a re-scan comes back clean | malware reaches a person, or an infected `.eml` is kept as a Verlauf's original |
| Redaction of other projects' addresses | receive job | — | another tenant's token learned (the original stays unredacted and gated) |
| `project:documents:write`, candidates for the viewer | service | 404 | a non-writer reads held mail, or a writer learns restricted names |
| Per-target folder write, type, scan, acknowledgements, `ifMatch` | `decision.ts` | 409 / 403 | a filing the decider was not entitled to |
| `decision_id` FK to a `file`, person-shaped decider, clean card, follower FK, `filed_is_clean`, `waiting_is_scanned`, and 0197's sender rule (frozen class, `via = 'sender'` only for the verified sender's own clean mail, a claimed mail filed only by its member) | Postgres | statement refused | a part filed without a `file` decision, a decision by a `system:*` actor, a card carrying an acknowledgement, a follow decision without its follower, a follow's attachment without the text it appended, unclean or flagged, or into a folder to be made (0252), or a part filed or waiting without a clean scan. The database cannot tell a code path that writes a real person's id from that person: that is the static ratchet's and the filing job's (it runs in the decider's session) |
| `requiresPersonConfirmation` | door | refused with a link | an injected outside agent cannot file |
| Filing as the decider (or follower) | job | `last_failure` | nothing past an ordinary upload by that person |
| Static ratchet | `review-first.spec.ts` | CI | — |

HTML is never rendered: the approval view shows the reader's extracted text,
as text, links inert, and the list of attachments (name, type, size, and the
scan when it is not clean); the wire carries no HTML at all
(`InboundMailTextView`). `inbound-mail-detail.spec.ts` pins it with a mail
whose text, quote header and invitation hold `<script>`, `<style>`,
`<iframe>` and a tracking `<img>`: none becomes an element. Previews before
filing only for clean images and PDFs, drawn client-side in the sandboxed
viewer; Office files show their tile until filed (no Gotenberg on a stranger's
file).

**The size a mail may have.** 25 MiB as sent, headers and base64 included
(`INBOUND_MAIL_MAX_MESSAGE_BYTES` in `lib/inbound-mail/inbound-mail-vocabulary.ts`,
the most Cloudflare Email Routing hands the Worker), so about 18 MiB of
attachments (`INBOUND_MAIL_MAX_ATTACHMENT_BYTES`). The webhook's 26 MiB and
Envoy's 27 MiB sit above it. Every place that shows the address states both
numbers from those constants, with a link to Dateien for anything larger.

## Observability

- PostHog: `inbound_mail_received`, `_refused`, `_dropped`,
  `_receive_failed`, `_expired`, `_decided`, `_reported`, `_suggested`, `_address_created`,
  `_address_rotated`, `_address_forwards_changed` (a count, never an address),
  `mail_thread_followed`, `mail_thread_original_downloaded`
  ([`posthog-events.md`](../observability/posthog-events.md)). Ids, codes and
  counts only.
- Langfuse: the suggestion's `filing-fit` generation (`surface: inbound_mail`)
  with its `inbound-mail-suggestion` outcome event, the decision score
  (`DECISION_SCORE_NAME`) (subject `inbound_mail_suggestion`; a part left
  unfiled, a mail dismissed whole and a text appended to a Verlauf are no
  verdict on the suggestion and write none) and `mail-thread-match`
  ([`langfuse.md`](../observability/langfuse.md)). Every trace of one mail is
  in the Langfuse session named by the mail's id, and carries it as
  `mail_id`. `/v1/mail/read` makes no model call.
- Audit (`lib/audit/schemas.mjs`): `inbound_mail.received`, `.expired`,
  `.part_read`, `.original_read`, `.decided`, `.reported`; `inbound_mail_address.created`,
  `.rotated`, `.deleted`, `.forwards_changed` (a count); `mail_thread.follow_started`, `.follow_ended`,
  `.entry_detached`, `.original_read`.
- Operator alerts: the `[Projekt-E-Mail]` rules of the Product incidents
  alert (`deploy/posthog/alerts/product-incidents.sql`, every stack, hourly):
  three or more refusals of ours on one host in an hour (any reason but an
  unknown address, a switched-off office or an oversized mail, `unavailable`
  included); a host that has only refused for six hours; a single refusal for
  `misconfigured`, `body_truncated`, `body_overlong`, `bad_digest` or
  `cap_reached`; and a host that took mail on three of the last seven days and
  none for 24 h. A bad signature has no rule: it is refused before the handler
  and sends no PostHog event. An address near its byte cap is told to the
  project's managers in the app (sweep 14), not to the operator. The last two
  rules are in the file; the live insight runs them only once they are pasted
  into it ([`deploy/posthog/README.md`](../../deploy/posthog/README.md#alerts)).

## Where it lives

| What | Code |
|---|---|
| Transport (address, sender authentication, MIME, automatic mail, the Worker contract) | `apps/workspace/bff/inbound-mail/{address,sender-auth,mime,automatic-mail,contract}.ts`; hostile corpus `__fixtures__/hostile.ts` |
| Webhook, staging, receive job | `apps/workspace/app/api/internal/signed/inbound-mail/route.ts`; `lib/inbound-mail/{receive,staging,receive-job,screening,read-client,malware-scan}.ts`; a forward's original `lib/inbound-mail/{original-message,receive-original,receive-original-repository}.ts` |
| Review service, decisions, candidates, wire | `lib/inbound-mail/{service,decision,candidates,access,address-service,inbound-mail-wire,sender-risk,review-defaults,thread-groups,forwarded}.ts`; reporting a fraud `apps/workspace/bff/inbound-mail/report.ts` |
| Filing | `lib/inbound-mail/{file-job,filing-repository,quiet-batch,batch-effects,entry-attachments}.ts` |
| The sender rule | `lib/inbound-mail/{sender-class,receive-sender,sender-filing,sender-file-job}.ts` |
| Threads | `lib/mail-thread/{mail-threading,rematch,render,append,originals,detach,archive,mail-origins,ingest-facts}.ts` |
| Following | `lib/mail-thread/{follows,follow-repository,follow-eligibility}.ts`; `lib/inbound-mail/{follow-candidate,follow-job,follow-filing,suggestion-wait}.ts` |
| Sweeps and notices | `lib/inbound-mail/{sweep,sweep-repository,announce,notice-repository}.ts` |
| Suggestion | `lib/inbound-mail/{suggest,suggest-job,suggest-scores,sender-memory,sender-memory-repository}.ts`; `lib/filing/judge.ts`; `apps/agent-host/src/agent_host/routes/filing_fit.py` |
| The Python reader | `apps/agent-host/src/agent_host/mail/`, route `routes/mail.py` |
| The UI | `apps/workspace/ui/features/inbound-mail/`; the E-Mails tab `features/documents/components/mail-thread/` ([`docs/ux/inbound-mail.md`](../ux/inbound-mail.md)) |
| The edge | `deploy/pulumi/src/platform/{inbound-mail,inbound-mail-worker,email-routing}.*`; `shared/inbound-*.json` |
