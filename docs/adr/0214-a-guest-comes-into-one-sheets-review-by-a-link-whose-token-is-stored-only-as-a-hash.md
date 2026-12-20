---
status: accepted
date: 2026-12-04
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A guest comes into one sheet's review by a link whose token is stored only as a hash

## Context and Problem Statement

ADR-0210 lets people outside the office take part in a drawing review: a
structural engineer, an MEP planner, the client. They are `review_guests`, with
no account, and they can hold and raise items. It left open how a guest reaches
the sheet.

The round-6 design has the office start a round and add a guest "via link · this
sheet only". The guest opens the link, lands on the item waiting on them, and
sees only what is shared with them. Everything else on the sheet, and everything
else in the office, must stay out of reach.

## Decision Drivers

* The link is the guest's only credential. Whoever holds it can act as the guest
  until it ends.
* The office must be able to see when a link ends and to withdraw it. Withdrawing
  it ends a session that is already open.
* The link must not reveal which tokens exist: no enumeration, by answer or by
  timing.
* A guest reaches one document, and only the items they may see. The server
  filters; the browser receives nothing else.
* A guest never reaches chat, Ask ARCHOS, the directory, search or the inbox.
* Tenancy stays as it is: every query runs under `withTenant` with RLS on.

## Considered Options

* A random token stored as a hash, exchanged for a signed session cookie
* A signed, self-contained token in the link (a JWT)
* An account per guest (WorkOS magic auth)
* The token as a bearer header on every API call

## Decision Outcome

Chosen option: **a random token stored as a hash, exchanged for a signed session
cookie.** It is the only option that can be withdrawn at once, keeps nothing a
leaked database could replay, and keeps the token out of the page.

**The link** (`bff/guest-review/token.ts`, migration 0299). A token is a 16-byte
selector and a 32-byte verifier, base64url: 65 characters. `review_guest_links`
keeps the selector, to find the row, and a SHA-256 of the whole token under the
domain `guest-link:v1`. The token appears once, in the answer that made it,
and never again. A link is bound to one guest and one document. It ends after 30
days by default, 90 at most. The office sees each link's state (`active`,
`expired` or `revoked`) and when it was last opened.

**The door** (`GET /g/<token>`, rewritten to `/api/guest/enter/<token>`,
`bff/guest-review/entry.ts`). The door is charged before any lookup:
`guest-link-client` per client (20 per 10 minutes, at most 5 in 10 seconds) and
`guest-link` for the deployment. The selector's organization comes from a
SECURITY DEFINER function, `review_guest_link_organization`, which returns
nothing else. The row is then read under that organization's tenant. The hash is
compared in constant time, even when no row has the selector. An unknown,
malformed, revoked or expired token, or a guest no longer in the round, gets the
same answer: a 303 to `/g?link=closed` that clears the cookie. A good token
starts a session and sends the browser on to `/g`, so the token leaves the
address bar at once. The door and `/g` send `Referrer-Policy: no-referrer`.

**The session** (`bff/guest-review/session-cookie.ts`). The cookie is
`review_guest`: the organization, the link id and an expiry, HMAC-signed under
`guest-session:v1` with `INTERNAL_API_TOKEN`. It is HttpOnly,
SameSite=Strict and Secure (except local development over http). Its `Path` is
`/api/guest`, so the browser never sends it to another route. It lasts 12 hours
at most, and never past the link's end. On every request `requireGuest` reads
the link, the document and the round again. A withdrawn or expired link, a guest
taken out of the round, or a document moved to the bin or made personal ends the
session on its next request.

**The guest API** (`app/api/guest/**`, `bff/api/guest-route.ts`). These routes
are built with `guestApiRoute`, which needs no member session and checks no
permission. Each route still declares, in `authz.enforcedBy`, what holds the
guest to what they may reach. The factory:

1. checks `Origin` on every write;
2. resolves the guest;
3. charges `guest-request` per guest, and the default mutation budget on writes;
4. runs the handler under `withTenant` of the guest's organization.

The routes cover:

* the session;
* the round, the visit and the response;
* the PDF;
* the items, and one item;
* a reply;
* noting changes.

Nothing else exists under `/api/guest`. Chat, search, the directory and the
inbox have no guest route. An office route answers 401 to a guest, because a
guest has no member session.

**What a guest sees** (`bff/guest-review/visibility.ts`). A guest sees an item
in full when it is shared with them or with every guest, raised by them, held by
them, assigned to them or done by them. Of an item they may not see, they get
only its change when it carries one: number, place and the facts, never the
title, the thread or the people. A suggestion nobody took over, and a
measurement, are never sent. Of a visible item, the office's own facts are
blanked: finding, delegation, carried-from, also-in. The round's people are the
guest and whoever raised or holds what they see. Another guest's response stays
with that guest.

**What a guest may do** (`bff/guest-review/guest-service.ts`):

* raise a correction, question or note to the office's reviewer, shared with
  themselves alone;
* reply on an item they see in full;
* mark done what waits on them;
* take back their own done;
* send back or confirm what they raised;
* note changes;
* respond to the revision when their role is `responds`.

Any other change answers 403. A guest's done is sent to the raiser at once;
guests have no separate send step.

**The office side** (`bff/guest-review/office-service.ts`):

* `GET` and `POST /api/documents/[id]/review/guests` list and make links; making one needs the entitlement flag `review-invites`, as widening a round does (ADR-0210);
* `DELETE /api/documents/[id]/review/guests/[linkId]` withdraws one.

Each needs write access to the document. A personal file is not reviewed with
guests. Making a link adds the guest to the open round. The agent reaches these
routes as `review-guest-link-list`, `review-guest-invite` and
`review-guest-link-revoke`. The latter two carry `sensitivity: 'access'`.

**The page** (`app/g/page.tsx`, `ui/features/documents/components/review/guests/`). The guest page
renders the office's drawing review, with three differences:

* While it is mounted, a fetch router maps the office paths of the one document
  to the guest API. Every other `/api` call gets a 404 in the browser, so a
  missing guest route fails closed.
* The live room is a quiet stand-in.
* The inbox is empty.

### Consequences

* Good: a stolen database holds no usable link, and a withdrawn link ends an
  open session at once.
* Good: the guest surface is one route tree and one factory. Each guest route
  states its rule in `authz.enforcedBy`, and `authz-coverage.spec.ts` counts
  them.
* Good: the office reads each link's state and last use, and the token is never
  listed.
* Bad: every guest request reads the link, the document and the round again: a
  few queries more than a member's request.
* Bad: the fetch router is a second list of what the review calls. A call it
  does not know answers 404 to the guest until a route and a rule are added.
* Bad: guest actions do not raise notifications yet. The office sees them in
  the review and live on the room.
* Neutral: rotating `INTERNAL_API_TOKEN` ends every guest session. The links go
  on working.

### Confirmation

* `apps/workspace/bff/guest-review/guest-api.integration.spec.ts` (run by
  `task db:test:rls`, listed in `scripts/rls-test-db-suites.txt`) drives the
  real routes against Postgres. It checks that:
  * only the hash is kept;
  * unknown, malformed, revoked and expired links get the same answer, and one
    client is held after five tries;
  * an office-only item is absent from the list, by id, to change and to answer;
  * an item of another document is not there;
  * a write without the page's origin is refused;
  * a changed signature, a withdrawn link and a guest out of the round each end
    the session.
* `visibility.spec.ts`, `token.spec.ts`, `session-cookie.spec.ts` and
  `ui/features/documents/lib/guest-review/guest-routes.spec.ts` pin the rules above,
  unit by unit.
* `authz-coverage.spec.ts` requires `authz.enforcedBy` on every `guestApiRoute`.
  `tenant-slot-coverage.spec.ts` counts it as a slot factory. `rls-coverage.spec.ts`
  holds `review_guest_links` behind `secure_table`.

## Pros and Cons of the Options

### A signed, self-contained token in the link

* Good: no table and no lookup.
* Bad: it cannot be withdrawn without a deny list, which is the table again.
* Bad: the office cannot see when it was last opened.

### An account per guest

* Good: the identity provider does the sign-in.
* Bad: the design asks for no account. A WorkOS user is a member of the
  organization, which brings the directory and every member route into reach.

### The token as a bearer header

* Good: no cookie.
* Bad: the token sits in the page's script and in every request, and outlives
  the visit. An HttpOnly cookie scoped to `/api/guest` keeps it out of reach of
  script.
