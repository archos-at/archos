# ARCHOS: the vision

**ARCHOS is the workspace a planning office lives in.** The office runs its
work in it: every project, every process, the whole organization. ARCHOS, the
agent, is a colleague in that office who does part of the work.

This is the one document that says what the product is. Every README, guide,
prompt and design note describes ARCHOS this way. When one of them reads like a
question-answering tool about building law, it is out of date, and fixing it is
part of the change that noticed it.

It is written in English concepts that hold in any country. A German word
appears only as the copy a German-speaking office reads, in „…“. The domain
words are in [`CONTEXT.md`](CONTEXT.md).

## Why it exists

An architect's work is spread across a file server, a document-exchange portal,
mail, CAD, a building model, spreadsheets, and the heads of the people who did
the last project. A building law sits behind every decision, and nobody keeps
it all in view. The office's knowledge exists, in hundreds of documents and
past projects, but nobody can find it when it would help.

ARCHOS puts the work in one place where an agent can read everything the office
holds, and lets that agent take part in the work. The value is neither the
storage nor the chat. It is a colleague who has read the whole project and
works in it, in a record the office can trust: which revision is current, what
was agreed, where a claim comes from, what was checked and what was not.

## Where the office lives

A software team writes its code in an editor and lives in its issue tracker,
because that is where work is held, handed over, decided and seen. A planning
office draws in CAD. Everything else it runs today in mail and folders, which
nobody chose for that. ARCHOS is the place for everything else, connected to
the drawing and the model.

That is the destination, years out. The scenes below are the star, written
before the landing
([working style](docs/contributing/working-style.md#aim-at-the-north-star-land-on-the-clouds)).

| Who | When the office lives in ARCHOS | How they meet it until then |
|---|---|---|
| A drafter or intern | The day starts with their issues, each shown at its place on the drawing. A project they join briefs them. A change drawn once is carried through the other drawings by the agent over the CAD connection, and they accept the result | A document someone sends them, an issue assigned to them |
| An architect | Works an issue through: research, a check, a schedule. Hands parts to the agent, sees its working, and closes the issue with the decision and its sources | One question, one check, one comparison |
| A project lead | Runs the project from one view: what came in, who owes what, which revision is current, what the authority is waiting for. Project mail lives in the project. Approving a revision there is what every check and colleague then uses | Mail forwarded to the project, an answer in the thread |
| A partner | Sees across projects where attention is needed, derived from issues and due dates, never reported by staff. Reads no one's private questions | A demonstration, a contract, the first upload, the cost |
| Office management and IT | Have nothing to file and nothing to tidy. Their work is rights, retention and the connection to the office's own storage | The same, plus what still has to be uploaded |
| A guest: a consultant, the client, an authority | Answers an issue without a seat | Mail |
| An agent, the office's own or ours | Works on the same issues through the same door, with the rights of the person who sent it | The MCP server ([`agent-surface.md`](docs/architecture/agent-surface.md)) |

Read the last column as the path and the middle one as the destination. A fact
about today is where we start, never a boundary of the product.

| Path: true today, meant to end | Destination: stays true |
|---|---|
| Staff spend the day in CAD and mail | A person designs, decides and signs |
| Mail is the main way in | Every claim is a place a person can open, and what was not checked is listed |
| Files are uploaded | A person's own questions are private from the office's management |
| Almost every change waits for a yes; the exceptions are on the [trust ladder](docs/architecture/agent-capabilities.md#the-trust-ladder) | The office's data stays the office's |
| The conversation is the centre | The agent does not design |
| Our own team keeps its record elsewhere | A quiet voice that promises only what the product does |
| One country's building law is released | The office's finances and client relations stay in the tools built for them |

What has to be true for the middle column, and is not yet:

- **The record keeps itself.** Documents, mail and model revisions arrive
  without anyone feeding the workspace. Every earlier system an office
  maintained by hand was abandoned. The agent keeping the record is the one new
  fact, and the whole long view rests on it.
- **The workspace holds the record even where it does not hold the files.**
  Issues, decisions, the status of every revision and the mail thread live
  here while an office's files may stay on its own storage.
- **Moving through the workspace is instant.** A person waits only for work
  the agent does, and the agent says how long.
- **CAD is connected both ways**, and the workspace never becomes a CAD.

## The issue

One matter that someone has to settle is an **issue**, the word and the shape
every tool the office and its consultants already use gives it: an issue in
Linear and GitHub, a topic in BCF, the open standard building tools exchange
them in. It has one assignee, a status, a due date, a thread, and the place it
points at: a region of a drawing, a passage, an element of the model, a mail.

Everything that needs settling becomes an issue or attaches to one: a point
from a meeting, a finding of a check, a question a consultant has to answer, a
notice the agent raises about a new revision. The meeting walks through the
open issues and its minutes are derived from them. A closed project's issues
are the office's memory of what was decided and why.

Three things are not issues, and each keeps its own word ([`CONTEXT.md`](CONTEXT.md)):
a **proposal** is a change to the record waiting for a yes, a **task** is a
procedure the agent runs, and the **inbox** is where a person's notifications
wait. An issue the agent or a guest raised waits in **triage** until someone in
the office accepts it. Today an issue exists only on a page of a document, under
the code name `annotation`; the names to move are in
[`naming.md`](docs/contributing/naming.md#terms-under-review).

## The stands

ARCHOS holds an opinion about how the office's record is kept. Each stand is a
default built into the product, never a rule a person reads, and each refuses
something offices ask for.

| Stand | What it refuses |
|---|---|
| **What already exists is used.** A concept another product or a standard has settled keeps its shape and its word | A workflow or a word of our own for a thing the office already knows from its other tools |
| **One current revision**, set by a person, used by every check. An earlier one is switched off, never deleted | Reading everything in the folder as if it all counted |
| **One assignee** on every issue | Several people responsible for one matter |
| **Every claim is a place**, absence is reported as absence, and what was not checked is listed | A fluent answer the reader cannot open |
| **Ask only what cannot be derived, once** | A confirmation for each of fifty documents |
| **One place to ask** | A second search field with other results |
| **Work arrives.** Nobody feeds the workspace | A filing duty for the office |
| **What leaves the office reads like the office**: its template, its length | Eleven pages where the office writes three |
| **Private first**, and visibly so | A view for management into what staff asked |
| **No meter in front of people who should ask freely** | A balance that teaches staff to ration questions |
| **The person designs and signs** | Generated designs, and an agent that decides |

The stands concern the record. They widen into how a process is run (a
submission, a meeting, an approval) only on evidence from many offices' work,
and they never reach the design. They stay quiet about how an office arranges
its folders, its people and its fees. The office protocols behind each stand
are kept by the product owner, outside this repository.

## What ARCHOS does today

ARCHOS helps wherever an architect spends the day. Building law is one of these
places, not the frame around them.

| The architect's work | What ARCHOS does there today |
|---|---|
| Starting a project | The setup asks for the facts that decide the rest: where the site is, the building's class, its structures and uses. ARCHOS derives which regulations apply, keeps a record of the people involved, and keeps the profile current as the project establishes new facts. |
| Files and the office's library | Folders, uploads of whole folders and archives, office files shown and cited page by page. ARCHOS reads every upload and says what it is, what it found, which of its revisions is current, and what is missing or could not be read. Sensitive uploads are screened before any model sees them. The office's library holds the office's own documents, on every project. A mail archive can be filed mail by mail. |
| The building model | IFC models in the browser: structure, quantities, revisions, 3D with sections and measuring. ARCHOS reads and measures their elements and checks the model against the requirements that apply: each rule passes, fails, or names the property the model would have to publish to decide it, with the threshold and the clause. A person's confirmations are recorded, and the open issues go back to the CAD program as BCF. |
| Questions about the work | About a document, a folder, a decision, the model, the law. Answers come from the project's files, the workspace's own records, the office's library, the legal corpus and the web, whichever the question needs. Every claim shows where it comes from (a cited passage, a record, a measurement, or an estimate marked as one), and the derivation is visible. |
| Handing over work | Tasks run on their own under the requester's permissions. Schedules repeat them. Skills hold how a person, the office or a project works: the steps, not the rules, which come from the knowledge of the site. |
| Writing | ARCHOS drafts file notes, minutes, checklists, area schedules and reports into the project. A person approves them, ARCHOS revises them from a reviewer's comment, and an approved document counts as office knowledge. ARCHOS proposes moves, renames and folders, and nothing changes until someone accepts. |
| Working as a team | Shared conversations, mentions, an inbox, issues with an assignee, live presence, custom roles and folder access per role, a download log. |
| What the office knows | Project memory, the office's standing instructions, similar closed projects, what an authority asked for before, and the experience a closed project leaves behind. Closing a project proposes what to clear out and records what the office learned. |
| Building law and standards | The regulations, laws and standards released for one country so far, read from that country's records, and standards an office uploads itself, cited at the passage. Each further country is a set of records, not a new product ([`country-extensibility.md`](docs/architecture/country-extensibility.md)). One capability among the others, and a deep one. |

Every capability, with where it lives in the app and whether a person confirms
it: [`docs/product/capabilities.md`](docs/product/capabilities.md).

## Where it is going next

These are directions with a document behind them, not promises:

- **The office's own agents.** The workspace is open to them. Anything a person
  can do in ARCHOS, their agent can do through ARCHOS's MCP server, with the
  person saying yes or no
  ([`docs/architecture/agent-surface.md`](docs/architecture/agent-surface.md)).
- **The office's past as knowledge.** An importer that reads an office's
  archive for facts and decisions, and reference sheets for tenders
  ([`docs/roadmap/office-experience.md`](docs/roadmap/office-experience.md)).
- **Reading drawings, not only text.** Measuring from 2D drawings
  ([`docs/roadmap/plan-measurement-from-drawings.md`](docs/roadmap/plan-measurement-from-drawings.md)).
- **Requirements that follow the project.** The model check against the
  requirements works today
  ([`docs/roadmap/ifc-compliance-ledger.md`](docs/roadmap/ifc-compliance-ledger.md)).
  The direction is one record of what applies and what is shown, across the
  drawings and documents as well as the model, carried across revisions
  ([`docs/roadmap/compliance-derivation-graph.md`](docs/roadmap/compliance-derivation-graph.md)).
- **An agent that holds work.** Longer tasks with a goal, a plan, a review and
  a decision that comes back
  ([`docs/roadmap/agentic-workspace-architecture.md`](docs/roadmap/agentic-workspace-architecture.md)).

## What ARCHOS is not

- **Not a question-answering tool.** A question is one way to hand ARCHOS work.
  The unit of the product is the project, the document and the issue, not the
  chat message.
- **Not a compliance assistant.** ARCHOS knows building law well, and it uses
  that knowledge in the work. It does not reduce the work to checking rules.
- **Not a file server with a chatbot.** ARCHOS reads the files, so the
  workspace knows what is in them.
- **Not the design author or the authority.** ARCHOS prepares, checks and
  suggests. People decide and sign.
- **Not one country's product.** A country's law, institutions and vocabulary
  are records
  ([`country-extensibility.md`](docs/architecture/country-extensibility.md)).
  No concept, name or rule of the product belongs to one country.
- **Not the office's practice-management system.** Hours, fees and clients
  stay in the tools built for them, connected where it helps.

## Principles

1. **Work, not answers.** Ask what the architect is trying to get done, not
   which question to answer. A feature that only makes the chat smarter is
   suspect. A feature that removes a step from the office's day is not.
2. **The office's language in copy, one English word in everything else.**
   Copy is in the office's language and uses the words of its trade. The
   concept behind a word has one English name, in code, in docs and in what an
   agent reads. Nothing knows a file is a drawing until its document type says
   so, so copy and code say document, file or revision (`CONTEXT.md`).
3. **Grounded and traceable.** A claim resolves to a passage a person can open.
   An action leaves a trace a person can follow. What ARCHOS cannot ground, it
   does not present as fact.
4. **A person at every one-way door.** Today ARCHOS proposes and a person
   confirms almost every change to the office's record. That is the first rung
   of a ladder, and each kind of action climbs it on a measured error rate; the
   few kinds already on the second rung are named where the ladder is kept:
   - *propose, then confirm*: where every kind of action starts;
   - *do, then show*: an action done and shown, undoable where the ladder says so;
   - *a person, always*: a one-way door for the office, such as approving a
     revision, sending anything outside the office, or deleting.

   Where each kind of action stands:
   [`agent-capabilities.md`](docs/architecture/agent-capabilities.md#the-trust-ladder).
5. **The office's own knowledge first.** The project's documents, the office's
   library, past projects and the office's conventions come before general
   knowledge. The base corpus serves the office, never the reverse.
6. **The whole organization.** Projects, people, roles and knowledge belong to
   the organization, and what one project learns, the next one can use.
7. **AI-native, not AI-added.** The agent works on the same file system,
   folders, revisions and records the people do, through the same API
   (ADR-0055). Everything it does is observable (Langfuse, ADR-0089).
8. **Use what exists.** Before a concept, a workflow or a word is designed,
   find the product or the standard that already settled it, and take its shape
   and its name. Ours is only what nobody has built: the office's record read
   and cited. How: [`naming.md`](docs/contributing/naming.md#the-concept-before-the-name).

## Staying necessary

Product-market fit is not kept, it is earned again. Attackers keep coming, from
frontier labs and from teams of three, so the product disrupts itself before
they do. Source: Cleo Lant, "Find PMF again", PostHog newsletter, 2026-08-25
(<https://posthog.com/newsletter/find-pmf-again>), a vendor post with anecdotal
evidence. These are the axioms we take from it.

1. **Write down how we die.** Keep three or four one-line threats, each naming
   who or what would make the workspace unnecessary to an office. Revisit them
   whenever the roadmap moves. A first draft, for the product owner to correct:
   - A general agent from a frontier lab, given the office's file server and
     mail, does enough of the work that nothing is needed around it.
   - The CAD and BIM vendors put an agent inside the CAD program, where the
     drawings already are.
   - The document-exchange portal, or an authority's own e-submission, adds
     the checks and the record, and the office never leaves it.
2. **Bet against ourselves, and judge the bet as a seed bet.** A bet that could
   replace part of today's product gets a small team and a blank slate. Before
   it starts, write down the criteria it will be judged on, its resources and
   the date of the decision to kill it or carry on. Do not compare its numbers
   with the established product's. Writing them down first prevents both an
   early kill and a bet that is funded forever.
3. **When offices assemble the next version themselves, the demand is proven.**
   An office that wires its own agent to the MCP server, to do what the
   workspace does not, is the strongest signal we get. Study what they built.
   It is a product signal, not a support case.
4. **Build first, then win the existing offices over.** Offices judge the
   product they use well and a category that does not exist yet poorly
   ("why risk what works?"). Validate a new category with something real
   behind a beta, not with a survey beforehand.
5. **Ask the disappointment question, early and often.** "How disappointed would
   you be if this disappeared?" Ask the architects on the team and the offices.
   Around 40% "very disappointed" is the usual bar. The team will tell you the
   truth before churn does, but only if you ask.
6. **Usage overrules vibes, including the owner's.** Vibes decide what to try,
   not what to keep building. Session replay and its summaries
   ([`posthog-migration.md`](docs/observability/posthog-migration.md)) and the
   Langfuse traces are the record. Existing offices judge against their old
   workflow, and new ones show what the product invites. Read both and do not
   average them. The number that says whether an office lives here: its people
   open the workspace on a day they have no question to ask.
7. **Build on what an attacker cannot copy.** Ours is the office's work in one
   place: its documents read and cited, the project record, the revisions, the
   issues and their decisions, what the office knows, and the trust to hold it.
   A new interface may share no code with today's UI, but it shares that data
   and the MCP server (ADR-0055, ADR-0122).
8. **Two speeds.** A **bet** ships before it is ready: to an office that asked
   for it, named a trial, with the date it is kept or removed. Losing most
   comparisons, renaming things and killing a bet two weeks after it shipped
   are what self-disruption looks like. A **staple** is what every office
   relies on, and it reaches an office only when it is
   [finished](docs/contributing/definition-of-done.md#finished-for-a-staple).
   The staples, a first draft for the product owner to correct: documents and
   mail arriving, the current revision, the answer with its sources, the
   cross-check of documents before a submission, the document that leaves the
   office, and a new office's first day.

## How to use this document

- **Deciding a feature:** does it help an architect do their work, in the
  office's language, in the place they already work? Which
  [stand](#the-stands) does it carry, and what has already solved it
  (principle 8)? Building law is a means to that, never the measure. Then
  [Staying necessary](#staying-necessary): which threat it answers, whether it
  is a staple or a bet, and what usage, not opinion, says to keep building it.
- **Writing a doc, a prompt or copy:** lead with the work. Mention the legal
  corpus where it is the topic, and describe it as the capability it is.
- **Disagreeing with this document:** change it in a pull request. A vision
  nobody may edit is one everybody ignores.

The engineering detail behind the agent's direction is in
[`docs/roadmap/agentic-workspace-architecture.md`](docs/roadmap/agentic-workspace-architecture.md).
