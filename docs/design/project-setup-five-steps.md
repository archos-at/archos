# Project setup in five steps

Status: building. Ticket: Jira KAN-70, the agentic project setup („Agentische Projekterfassung statt Wizard").
Builds on [agentic-project-intake.md](agentic-project-intake.md) and ADR-0111.
That document says how the agent reads a project. This one says what a person goes
through, step by step, and why each step looks the way it does.

## Why it is being rebuilt

Three pilot onboardings (feld72 30.09., BWM 13.10., GernerGernerPlus 19.10.2026)
and the internal sync of 19.10. said the same things.

- **There were three tools for one profile.** The create dialog asked „Der Agent
  richtet ein" or „Selbst ausfüllen". The setup page was one 3 000 px page with
  seven sections. The wizard had nine modules. The overview linked both. On
  19.10. the team fell back to „Fill it myself" during a live onboarding.
- **It did not ask what was open.** „Es gibt keinen Interview-Fallback, offene
  Punkte werden nicht abgefragt." The location logic was missing too:
  „Agent ermittelt zur Adresse die baurechtlichen Rahmenbedingungen und was
  dafür abgefragt werden muss."
- **The offices want a curated start.** Their folders hold many backups and
  working folders, so they want to choose what goes in. Every pilot asked for
  „eine überschaubare, aber reichliche Datenmenge statt Komplett-Upload".
  Sensitive data (Rechnungen, Honorare, Personal) is their first trust
  question.
- **„Einfachheit schlägt Funktionsumfang"** (BWM). „Zwei Klicks zu viel und
  das Tool wird nicht mehr genutzt."
- **Bugs met live:** the address field turned into a Bundesland select (fixed);
  a dropped folder was filed in another project (fixed); the language jumped
  to English; the overview was unreachable after creating (fixed in #1101).

## The ticket's flow, and how it maps

The ticket promises five steps, three of them with the person, with the chat
usable from the first minute. The setup is a stepper with these five steps,
opened as a sheet over the project (KAN-82): `?setup=<step>` on any project
page opens it there, with the page dimmed behind it, and closing it leaves the
project as it was, the chat and the documents usable and the reading running.
`/app/projects/[id]/setup` (and its old `?step=`) only redirects to the chat
with the sheet open. The sheet is `components/setup-sheet.tsx`, mounted by the
project layout on the design system's `PageSheet`. The step shown is kept per
project in `project_intakes.setup_step` (migration 0323, `PUT
/api/projects/[id]/intake/step`, written by whoever may decide), so reopening
the setup lands on it on any device; `?setup=resume` opens there, and with no
step kept yet the setup picks one from its state (`defaultSetupStep`). While
the setup is unfinished, two entry points reopen it: a compact „Einrichtung ·
N von 5" with a thin bar in the project sidebar, and a card above the chat's
composer on its start screen („Einrichtung: Rückfragen“, darunter „Schritt 4 von 5 · 3
Rückfragen offen", the documents read while some are unread). Both read one
store the sheet publishes into (`components/shell/setup-progress.ts`; the
entries are `components/shell/setup-entries.tsx`), and both go once the
setup is finished. A finished setup still counts its open questions: the step says „N offen“, the finish note
and the overview lead to them, and they can be answered then (`completed-note.tsx`). The profile editor at
`/intake` is called „Projekt-Briefing“ everywhere, so only this sheet is „Einrichtung“. The create dialog is step 1's entry and stays
under a minute. Every step stays reachable, and nothing in one blocks the next.

| # | Step (`SetupStepId`) | Ticket | What the person does | What exists, what is built |
|---|---|---|---|---|
| 1 | Projekt (`project`) | Name, Status (+ Zeitraum), Adresse via Geocoder (Land, Bundesland, Gemeinde derived), Projektbeteiligte with roles, also external people with a Funktion, Beschreibung | Name, status, address and a line in the **dialog** (built). On the page: check what the dialog took, and add the **Beteiligte**. **Adresse** (KAN-79): the edit sheet's address field, like the create dialog's, searches the address register as you type (`GET /api/sites/search`, ADR-0172): streets from three letters, addresses once a house number follows, with or without commas ("Hauptplatz 1 Leoben", "8700 Leoben Hauptplatz 1"), with a unit after the number ("28/2", "28 Stiege 2 Top 5") searched as the building and kept in the line; picking a street fills it with postcode and place and leaves the cursor for the number. A picked address sets the site by its id, so Land, Gemeinde and the competent authority follow from the register, and a check mark at the end of the line says "Checked in the address register" with Gemeinde, Land and the register's attribution on hover or keyboard focus (`site-check.tsx`; a neutral mark says "Not checked" with the reason, a map pin "not official"); the step-1 card keeps one small attribution line under the address, since CC BY asks the BEV to be named wherever its data is shown. Adding or changing only the unit after a pick keeps it checked (`address-unit.ts`); any other edit asks the register again and shows it checked when exactly one address fits. No register (any country but Austria today) or no hit: the geocoder's hits, if one is configured, marked "found on the map, not official" and saved as typed text; else the typed line, marked not checked. Without the `site-resolution` flag the field and the save are as before. The project overview has no address edit, so nothing there changed: members with their project role, external people with their Funktion | Dialog built. Beteiligte: the Steckbrief keeps people apart from the profile (ADR-0091, ADR-0101). Reuse that record, do not invent a second one. **Stand** (KAN-77): a segmented control in the project card, In Planung / Eingereicht / Bewilligt / Abgeschlossen, with only that stage's dates below it: the project start (`projects.started_on`, a month) while planning, `filed_on@p1` once filed, `filed_on@p1` and `decided_on@p1` once approved, start and end of a closed project (read only; a project is closed in the overview, so „Abgeschlossen“ is chosen only by a closed or closing project). „Weiß ich nicht“ answers every date. Choosing „Eingereicht“ records `decided_on@p1 = pending`, „Bewilligt“ without a decision day records `decided_on@p1` as not known, and going back clears what the later stage held, so every choice is saved and reads back as itself (`procedure-stage.ts`) |
| 2 | Ablage (`filing`) | Upload the project folder from the office server. The agent proposes the folder and shows it **as a tree, confirmed per folder, not per file**. **Accept or change the blacklist for the project.** **Accept or change role permissions** | Choose the folder, see it as a tree, switch whole folders in or out (curated start), see what stays on the server and who sees which folder, upload | Built: the tree card (`components/filing/folder-choice-tree.tsx`, `folder-tree.ts`, backups, temp and old states proposed out by `default-exclusions.ts`) beside one summary card: what the agent reads, what the screening list holds back (the project's own terms in a sheet; migration 0158, ADR-0086 amendment of 2026-10-20), and folder access in a sheet. Footer: „N Dateien hochladen“, aside „Ohne Unterlagen weiter“. A drop on this step goes through the tree, never straight to the upload. When the reading of an upload starts, the step goes on to the reading by itself, unless a file failed or a folder is still being chosen. Preview: `/dev/project-setup-filing` |
| 3 | Erfassung (`reading`) | Background. Live progress: „Standort ermittelt", „23 Dokumente gelesen", „41 Werte gefunden, 6 Widersprüche, 9 Lücken". The person may leave the screen and is notified. The chat is already usable | Nothing required: watch, leave, open the chat | Built: the documents as a bar („9 von 23 gelesen", no time estimate: nothing the reading reports supports one), one milestone card (Standort, Werte, Widersprüche, Lücken), the values found with their page, the agent's own summary once the reading is over, the band „Sie müssen nicht warten" with the chat. Reading what is unread and adding documents are quiet links here. A failed reading is said here with „Erneut lesen" as the footer's action; the frame's alert says it on the other steps |
| 4 | Rückfragen (`questions`) | All Rückfragen and **document requests** on one screen, done in one pass. Upload right at the entry. Starts after the reading. Only gaps that change the legal classification. Closed projects: few questions | One question at a time: answer, „Weiß ich nicht", or hand in the document that answers it | Built: the round (`lib/question-round.ts`) listed on the left in three groups, what is missing, the location documents the register asks for, and the **contradictions**, which are settled here and counted in this step's note. The current question in one card with the wizard's own control and a hand-in row. The row asks for the document the value is usually in and says what the value decides (KAN-70), on a phone inside the one target that picks the file; a file of that kind that could not be read, or only in part, is named above it with „upload a readable copy or enter the value“. On a phone the list goes and the answer is the footer's action. The optional interview of other open needs is folded behind „Weitere Angaben" |
| 5 | Steckbrief (`profile`) | Values grouped by topic, each with source, confidence and **Planausschnitt**. Order: contradictions first, decisive values one by one, the rest in one confirmation. Then the derivations (GK, Hochhaus, …) to confirm, and the rule set's Ampel | Confirm the Gebäudeklasse (its working folds under „Wie gerechnet?"; when the project raises an existing building's class, the card shows the Bestand's class as a muted tile beside the planned one and names the measured values that crossed a limit of the classification table), see which Richtlinien apply (chips, the reason in words on a peek, and above them the day they are read on: „Stand 14.11.2024 · aus der Einreichung“, or today when no filing day is known; no Übergangsbestimmung is recorded for any Land, so the line claims none), check what the agent found in one table (the most decisive rows up front, the rest folded by topic, each source peeking its page excerpt), take values one by one or all open at once, finish. Contradictions are decided in the Rückfragen; a quiet line points there while one is open | Built to the approved mockup: `steps/profile-step.tsx` over `profile/class-card.tsx`, `profile/rules-card.tsx`, `profile/findings-card.tsx`, `profile/source-peek.tsx`. Finishing an ongoing project goes at once (what is not confirmed stays a suggestion); finishing a past one asks first, since it closes the project |

The Steckbrief also shows the project's mail address (KAN-82):
`profile/mail-address-card.tsx` reads it through `GET /api/projects/[id]/inbound-mail-address`,
copies it with one click and says in one line that mail sent there lands in the
project's documents. It draws nothing while the address loads, when the project
has none, or when the route refuses: the office has no inbound mail, or the
reader may not review the project's mail (`requireMailReviewer`, the same check
that places the tile on the overview). Rotating stays in the project settings.

## What an upload gives back

Under the empty project chat (`FirstFindings`), a person who has not written in
the project yet gets an answer to the upload without waiting for the setup, and
without a model call of its own:

- **A finding per file**: the summary the upload's own reading already stored
  (`document_search_facets.summary`), or „wird gerade gelesen“ until it is there.
- **Three questions about these files** (`bff/projects/starters.ts`): the wording follows the kind of
  document the reading recognised, so minutes ask what was decided and a permit
  asks for its conditions. A click puts the question into the message field.

Questions written by a model from the content, as NotebookLM does, would read
better. They would cost one short call per upload batch over the stored summaries
(about 2,000 tokens in, 150 out), one Langfuse step and a table to keep them.
Not built: the fixed wording already leads to a cited answer.

## Rules for every step

- One organism per step in `apps/workspace/ui/features/project-intake/components/steps/`,
  taking `SetupStepProps` from `steps/types.ts`. A step never reads another
  step's state.
- **One screen, one primary action, always in the same place.** The frame
  (`setup-frame.tsx`) owns a slim bar on top (Einrichtung and the project, the
  five steps inline, „Später fortsetzen", which closes the sheet; on a phone: back, „Schritt N von 5"
  with a menu of the steps, and the step's own progress) and one footer
  (the step count on the left, the primary action on the right; full width
  under a thumb). A step names its action, a quiet second way on, a note and
  its progress with `<StepFooter>`; a step that names none gets „Weiter zu
  <next step>". Nothing else in a step looks like a primary button. Details
  are folded behind a link, never stacked. The approved mockups are the spec.
- Copy goes in the step's own i18n namespace (`intakeProjectStep`,
  `intakeFilingStep`, `intakeReadingStep`, `intakeQuestionsStep`,
  `intakeProfileStep`, and `intakeShell` for the frame), in `en` AND `de`.
  The namespaces exist and are empty. German is the product language, so
  write it first and make it good. English is the twin.
- Compose atoms (`components/ui`, shadcn-based). Reach for what is there
  (`ChoiceCard`, `Item`, `InspectorSection`, `RaisedCard`, `Tree`
  if any, `Popover` + `Command` for pickers) before writing a `div`.
- A server change follows `apps/workspace/AGENTS.md`: a route is a thin adapter,
  the service owns logic and authorization, the repository owns SQL, and a new
  table gets `secure_table`. Each model call or check is observable in
  Langfuse.
- Each step ships with specs, and with a state in the `/dev/project-setup`
  preview (`?setup=<id>&state=<fixture>`). Fixtures live in
  `src/app/dev/_fixtures/project-intake.ts`.
- Never call a file a plan (`CONTEXT.md`, „Fassung").

## Not in scope

- Running our own geocoder.
  [ADR-0151](../adr/0151-addresses-are-geocoded-by-komoots-public-photon.md)
  points the address search at komoot's public Photon (superseding the
  self-hosted Photon of ADR-0120, which never ran). Where it throttles or
  fails, the address is the typed line and the Bundesland is the reading's to
  find. A geocoder hit never confirms an address; only the register does
  (ADR-0172).
- A German catalogue, Standortdienste (BEV, Landes-GIS): unchanged from the
  ticket's deferrals. Editions per Stichtag are ADR-0171's; step 1 asks the
  filing day and the Steckbrief names the day the law is read on.
