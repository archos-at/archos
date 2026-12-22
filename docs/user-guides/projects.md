# Projects

A project groups one building's files, folders, chats, research runs and building model under one shared context. Everyone with access works in it, and a chat started in a project searches that project's documents.

## Where the app opens, and the project overview

Opening the app (`/app`) opens **Neuer Chat** in the area you last worked in: the project's new chat if that was a project, a new personal chat if it was under Persönlich or anything else. It does not reopen the exact page. Your browser keeps the last place (the `last_place` cookie, scoped to `/app`), so it follows you between sessions on one device but not between devices. The first time, it opens a new personal chat. While you see no project, that chat shows the three steps to a first result with a button that creates the project, and one that invites colleagues if you manage members.

The **project overview** („Projektübersicht“) is no longer a home page: it is a window over the page you are on, like search. It opens at once, from the wordmark at the top of the rail (from Persönlich as well as from a project), **Übersicht** at the foot of the project picker, the search palette's **Alle Projekte**, the shortcut G then P, and the phone's project list; from the keyboard it stands at once, from a click it rises (on a phone from the bottom). Nothing underneath changes or reloads, and Escape or its close button brings you back to it. Opened by its address `/app/projects` (a link, a bookmark, a reload), it stands over a page of its own, and closing it opens the app where `/app` would.

- **Order.** Active projects first, the ones *you* last worked in at the top ("worked in" means a message you wrote in one of its conversations, so a colleague's busy week never reorders your overview); then paused projects, then closed ones.
- **Cards, then a list.** The first six projects in that order are cards; every other one follows under **Weitere Projekte** as a row. The title, **Neues Projekt** and the search stand still; the cards, the list and **Recently deleted** scroll under them inside the window, fading at the top once you have scrolled and at the bottom while more lies below. On a phone a row drops the clock before its date, so the date fits. A card shows the project's name, a gear to its **Projekteinstellungen**, and one line: its city and its phase („Wien · Einreichplanung“), or **Paused** / **Closed** for a project that is not active; a card without that line is only as tall as its name. A row shows the same name and line, when you last worked in it (or, if you never did, when the project last changed), and the gear, always in view. The project you are in is outlined. Clicking a card or a row switches to that project on the page you are on (see [Switching projects](#switching-projects)).
- **Search** („Projekt suchen …“) runs over every project, cards and rows alike, by name, place or brief, and shows the matches as rows.
- **New project** sits beside the title; **Neues Projekt** in the picker or the palette, and `/app/projects?new=1`, open the overview with its dialog already open.
- Organization admins additionally see **Recently deleted** under the cards, from which soft-deleted projects can be restored during the grace period.

The project picker in the rail opens on a search (focused with a mouse; on a touch screen the keyboard waits for a tap) and one list, **Projekte**, of the five projects you opened last in this browser, the overview's order filling up the five; the project you are in is always among them, in the last place if it would not have made the cut. **Alle Projekte anzeigen**, with the number left out, unfolds every running project in place, in that order (the cursor moves to the first project it added), and the search finds any running project by name, the ones behind the five included; closed projects stay in the overview. Every row carries a gear to that project's **Projekteinstellungen**: on the current row always, on another row while the pointer or the cursor is on it, and on every row of a touch screen. Choosing the current row only closes the menu. Under a rule, two equal buttons: **Übersicht** (the overview above) and **Neues Projekt**. On a phone the project sheet lists the same five, under **Zuletzt geöffnet** when all five were opened there and under **Projekte** otherwise, each with its gear, and the same row to unfold the rest; it ends in **Übersicht** and **Neues Projekt**.

Source: `apps/workspace/app/app/page.tsx`, `apps/workspace/ui/components/shell/landing.ts`, `apps/workspace/ui/components/projects/project-overview.tsx`, `apps/workspace/ui/components/shell/project-switcher.tsx`

### Switching projects

Switching to another project, from the picker or the overview, keeps you on the page you are on: from **Files** you land in the other project's **Files**, from **Projekteinstellungen › Gedächtnis** in its **Gedächtnis**. What belongs only to the project you left stays behind:

| You are on | You land on |
|---|---|
| Chat, with a conversation open | the other project's new chat |
| Files, inside a folder | its Files, at the top |
| A mail under Files › Mail | its Mail list |
| Automation, on a tab or view | its Automation, same tab and view |
| Settings › Members or Usage (they need rights you may not have there) | its Settings |
| The intake or setup of a project, or a page outside any project | its Chat |

Source: `apps/workspace/ui/components/shell/project-switch-target.ts`

## Creating a project

Click **New project** (or follow `/app/projects?new=1`, which opens the dialog automatically). Enter a name — optionally starting from a template — and create the project in your current WorkOS organization. The creator is automatically assigned the `project-admin` role.

To add a finished project as a reference for the office, create it as **closed**: name how it ended (**Completed** or **Not realized**), its Beginn if you know it, and the month its work ended, with the same rules as [closing a project](#closing-a-project). It opens on its Overview instead of the brief, and is read-only from the start: to add its documents, brief or people, reopen it, fill it in, and close it again.

If no projects exist yet, the page shows a centered empty state with a **Create your first project** action.

Source: `apps/workspace/ui/components/projects/create-project-dialog.tsx`

## Project page layout

Opening a project (`/app/projects/{id}`) lands you in **Chat** — the project root redirects there. The left sidebar navigates the project's sections:

| Section | Route | Purpose |
|-----|-------|---------|
| **Chat** | `/app/projects/{id}/chat` | Project-scoped conversations. An empty one, which is what opening the project shows, lists the newest documents (marked where a colleague added them since you last wrote) and the open points, yours first. Until you have written in the project, it instead says what each of the newest files holds and offers three questions about them; a click puts the question into the message field |
| **Files** | `/app/projects/{id}/files` | List, upload, and manage files |
| **History** | `/app/projects/{id}/history` | All conversations and deep-research runs; rows reopen in chat |
| **Jobs** | `/app/projects/{id}/jobs` | This project's scheduled prompts, and their run history (feature-flagged) |
| **Skills** | `/app/projects/{id}/skills` | The organization's skill toolbox (feature-flagged) |
| **Bürobibliothek** | `/app/office-shelf` | The office's org-wide shared files (feature-flagged) |
| **Inbox** | `/app/inbox` | Mentions, shares, and operational notices (feature-flagged); opened from the bell beside your name; on a phone it is a row in the menu |
| **Overview** | `/app/projects/{id}/settings` | The project hub, last among the project's sections in the sidebar: a dashboard of tiles, among them [Similar projects](#similar-projects), with members, memory, usage, documents and similar projects as sections behind it |

Every section except **Chat** shares one page header: a `{project} / {section}` breadcrumb, the section title, a one-line subtitle, and optional actions on the right. Chat is the exception — it is a full-bleed conversation surface with its own toolbar.

The former **Overview** and **Members** pages were consolidated into **Settings**; their old routes redirect there (the root redirects to Chat). The legacy **Research** page redirects to **History**. The wordmark at the top of the sidebar links back to **All projects** (`/app/projects`).

Source: `apps/workspace/ui/components/shell/app-sidebar.tsx`, `apps/workspace/app/app/projects/[id]/layout.tsx`

## Project brief and intake

The **project brief** is the architect-owned context ARCHOS works from — location (country, Bundesland), the type of undertaking, per-building geometry and use, technical systems and project context. You capture it in the **intake wizard** (`/app/projects/{id}/intake`), which follows the Projekt-Wizard specification: eight modules **A–H** (Projektbasis, Grundstück & Widmung, Bauwerke, Nutzungen, Technik & Energie, Verfahren & Sonderrecht, Projektkontext, Zusammenfassung), a mostly-optional adaptive questionnaire that ends on module H's review step. The first question in Module A is now the **country (Land)** — Österreich (AT), Deutschland (DE), Schweiz (CH), or Anderes Land — followed by the Bundesland only when the country is Austria. For projects outside Austria, the Bundesland question is replaced by a free-text Land/Region field. This ensures the jurisdiction signal (`country=<cc>` in the prompt context) travels all the way to ARCHOS, so answers correctly reflect the applicable legal framework. When you save, the wizard confirms the write with a toast — *"Projektprofil gespeichert — N Angaben erfasst"* — reporting how many facts were captured, then returns you to the project. A press on Save within half a second of „Weiter“ is ignored, so a fast run of „Weiter“ stops on the review step instead of saving past it.

The wizard implements four scopes: a project may contain one grundstück and **one or more Bauwerke** (added as duplicable cards in module C), and each building's selected uses (module D) expand into **use-zones** with their own key figures. Numeric questions carry one of three **answer modes** — *Wert* (confirmed), *Schätzung* (estimated) or *noch offen* — and yes/no questions add a third *noch offen* value. These modes are not cosmetic: a confirmed answer becomes a fact, an estimate becomes an unconfirmed assumption, and an open answer becomes an unknown, so the mode travels all the way to ARCHOS (the prompt context lists confirmed facts, assumptions and unknowns separately). Every question shows a *"Warum fragen wir das?"* legal rationale, and the modules marked as system derivations (Gebäudeklasse, UVP-Relevanz) collect the inputs those classifications need. Gebäudeklasse is not auto-computed yet: it is confirmed in the brief when known, and otherwise asked in chat before an answer that hangs on it.

Changing the location in the intake wizard takes effect immediately for new chats: the profile save clears both the cached project-context prompt view and the cached Bundesland used for jurisdiction-dependent RIS logic, so a saved location change is never served stale.

Source: `apps/workspace/ui/features/projects/components/project-intake-wizard.tsx`, `apps/workspace/bff/project-profile/`

## Project-scoped chat

When you start a chat from a project's **Chat** section, the conversation is tagged with the project's ID. The turn's signed decision includes the project's collection (`proj_{uuid}`) among its shelves. This limits knowledge retrieval to documents uploaded to that project.

Source: `docs/technical-reference/chat-flow.md`, `apps/workspace/bff/retrieval-scope/collection-scope-request.ts`

## Document management

Upload documents via the **Documents** tab. The upload flow:

1. File is uploaded to SeaweedFS (S3-compatible object storage).
2. A `documents` row is created in PostgreSQL with status `uploaded`.
3. The document is declared to the file service.
4. The file service reads the file and makes its passages searchable.
5. Document status transitions: `uploaded` → `pending` → `processed` / `failed`.

Documents are listed with their filename, content type, file size, status, and creation date.

Source: `apps/workspace/app/api/documents/upload/route.ts:20`, `apps/workspace/app/projects/[id]/page.tsx:24`

## Skills (feature-flagged)

The **Skills** tab (`/app/projects/{id}/skills`) is the organization's **skill
toolbox** (ADR-0046). A skill is a written procedure — a `SKILL.md` with a
name, a description and instructions — that the agent can be told to follow.
The page only exists when the skills feature is enabled for your organization;
otherwise the route 404s. It replaces the former Workflows tab.

The toolbox is organization-wide, even though you reach it from a project: it
lists every skill available to your organization — the ones ARCHOS ships plus
the ones your organization wrote. Each card shows where the skill came from,
which agents may use it, its description, and a preview of its verbatim
instructions. A shipped skill can be **cloned** into your organization and then
edited; a skill your organization authored can be edited or deleted. Without
`org:skills:manage` the page is read-only — everyone can see what exists,
because that is also what the agent sees.

A skill says nothing about *when* it runs or *what comes out*. It declares who
may use it, and that is all. Running one on a timer is what the **Jobs** tab is
for; running one in a conversation is what typing `/` at the start of a chat
message is for — see [Chat](chat.md).

Source: `apps/workspace/ui/features/skills/`, service in
`apps/workspace/bff/skills/`

## Jobs (feature-flagged)

The **Jobs** tab (`/app/projects/{id}/jobs`) is where a prompt is put on a
timer. **A job is a prompt** — the question you would have typed into a new
chat — that runs on demand or on a schedule. Nothing else is required: "summarise what changed in this project's folders every Monday" is a complete
job.

Managing jobs needs `project:skills:manage`; anyone with `project:view` can
read them and their history. Each job has:

- a **prompt** (required),
- an optional **schedule**: 5-field cron in a timezone you pick, or a single due
  date, or neither — then it runs only when you press **Run now**.

There is no output choice and no skill picker. Every task you create now
writes a report, which you find on the task and in its chat; a task that should follow a
playbook names it in the prompt with `/name`, the same way you would in a chat,
and the model reads the name and decides. Tasks created before this keep the
output they were saved with and keep running as what they are.

The builder asks one thing per step — **Auftrag**, **Wann**, **Prüfen** — and
the last step states when the task writes its report and what it reads, with the
request folded underneath it.

**What a task reads (Grundlage).** The form says it in one sentence that follows
your choice:

| You choose | A run reads |
|---|---|
| nothing | the whole project, and the standards and laws |
| files | only these files |
| guidelines | the whole project, checked only against these guidelines |
| files and guidelines | only these |

**When a run does not start,** the task says why in plain words, for example that
the project was paused. The technical message is folded under „Technische
Details“.

**Where a run's answer lands.** A run writes itself into the thread that
commissioned it, as one message: its progress while it works, its report when it
finishes, and what it tried when it broke. A standing task owns one thread and
each firing appends to it. The report stays on the task and in that thread; it
is not filed in the Ablage. If a run fails or is cancelled, the message
says so; the status and the sanitized error are also in the task's run history.

**Following a run.** Starting a run — with **Run now** or on its schedule —
produces a real research job, and the run history shows what that job is doing:
*Queued*, *Running*, *Completed*, *Failed* or *Cancelled*, refreshed while the
run is active. Each row opens the thread the run writes itself into —
**View progress** while it is still working, **Open chat** once it is not. One
destination, because the run's progress, its report and, when it broke, what it
tried are one message in that thread. **Run now** opens the history straight
away and its confirmation offers *View progress*, so a started run is never
invisible. A run that names no conversation — a headless or CLI job — states its
status without a link, because there is no thread to open. The same links appear
on the chat history sheet, which lists every research run in the project.

Schedules are validated server-side: 5-field cron, per-job IANA timezone, and a
minimum cadence of `SKILL_MIN_INTERVAL_MINUTES` (default 15 minutes). Any
job may be scheduled — an attached skill can no longer veto it, because whether
something should run on a timer is a property of the job. Every run — scheduled
or manual — is subject to the async-job admission caps; rejected occurrences
appear as *skipped* runs in the history.

Source: `apps/workspace/ui/features/jobs/`, service in
`apps/workspace/bff/jobs/`

## The Steckbrief

The **Steckbrief** tile on the project overview keeps the key facts that stay once a project is closed: when, where and with whom. It is a summary; **Bearbeiten** opens it for editing.

- **Period**: Beginn and Abschluss, as months, shown as one line („seit März 2026", „März 2026 – Sept. 2027"). Until someone sets it, the Beginn is the month the project was created in ARCHOS; change it when the work began earlier. The Abschluss is not a field: while the project runs it reads *ongoing*, and it is the month you name when you [close the project](#closing-a-project).
- **Address**: the project's address from the brief (edit it in the brief).
- **People involved**: the project's members are listed on their own, from when they were added to the project; nobody types them in. Add their function and company if you like. Someone removed from the project stays on as *former*, until the month they left. Add by hand whoever worked on the project without an ARCHOS account: external planners, the client, staff from before ARCHOS. For each person ARCHOS keeps name, function, company and from–to, nothing else (no e-mail, no phone number), and it does not use these details when it answers.

Whoever may edit the brief may change the Beginn and the people. In a closed project the Steckbrief is read-only, but the project's admins can still remove a person: removing a person deletes every detail about them for good, which is how a request to erase someone's data is met. A member cannot be removed from the Steckbrief while they are on the project; take them off the project in **Members** first.

## Similar projects

The project hub's **Ähnliche Projekte** tile names the three closed projects most like this one, each with what it shares and how many decisions and Bescheide it holds; it names only projects that share something. Its link opens the section behind it (`/app/projects/{id}/settings/references`; the old `/referenzen` links redirect there), which lists the office's closed projects most like this one that you may open, at most twelve. They are the same projects, in the same order, that ARCHOS is given at the start of every chat turn and searches on its own when a question is comparative („wie haben wir das gelöst?"), see [chat](chat.md#searching-other-projects).

- **Verglichen nach** names what the comparison rests on: this project's Bundesland, Gebäudeklasse, Bauweise, uses and kind of work. A fact still *offen* makes the comparison coarser; **Im Briefing ergänzen** opens the intake wizard, offered only to someone who may edit the brief, so never on a closed project. A value ARCHOS only read from the documents is marked *aus den Unterlagen, unbestätigt*.
- Each card shows the project's period, Bundesland and the OIB edition it was planned under, what it has in **common** with this project (a trait either side only has from its documents is marked unconfirmed), the decisions it recorded with who stands behind each (*von einer Person bestätigt*, *aus den Unterlagen erschlossen*, *von ARCHOS notiert*, the same words ARCHOS uses when it cites them), and the conditions its Bescheide set. The footer counts everything the project holds, though the card shows the first few.
- **ARCHOS fragen** opens a new chat in THIS project with a question about that reference ready to send.
- Closed projects that share nothing recorded with this one are listed apart, under **Weitere abgeschlossene Projekte**, newest first; more than twelve are named as a count, and ARCHOS searches them too.

The page shows what you could open anyway: a closed project is open to the whole office, and a folder with its own access list stays as restricted as everywhere else.

## A project's lifecycle

A project is in one of three states, and moves between them only on purpose:

```
Active ⇄ Paused → Closed → (reopen) Active
```

- **Active**: being worked on. The normal case, so nothing marks it.
- **Paused** („Ruhend"): waiting, for a permit, a client decision or a tender, and going on later. It leaves the **Active** view of the projects list (the sidebar's project switcher marks it), and its scheduled tasks are skipped until you resume it. Nothing else changes: it stays editable, and visible to its members only.
- **Closed** („Abgeschlossen"): the work is over, whether the building was handed over or the project was never realized. Closing is what turns a project into the office's reference: read-only, readable by everyone in the office, and offered as a [similar project](#similar-projects) to every project like it.

Pause when the project is waiting and will go on; close when the work is over. Nothing is ever closed by a date.

You move a project from its **Overview**: the **Project status** card shows the three states with the current one marked and offers the moves from it, and the **…** menu next to the project's name offers the same. Every page of a paused or closed project opens with a line saying so, with **Resume** or **Reopen project** for whoever may. All of it needs the project's admin role (`project:manage`), and every move is recorded in the audit log.

### Pausing a project

**Pause** asks nothing, because nothing about who may do what changes; the confirmation offers **Undo**. While paused, scheduled tasks are skipped, not queued. **Resume** brings it back to **Active**: a recurring task runs again at its next turn, and a one-time task whose date passed while the project was paused runs right away.

### Closing a project

**Close project** takes three steps. Only the first asks anything you must answer; you can go back to any step you have seen.

1. **Completion** („Abschluss"): how the project ended, **Completed** (built or handed over) or **Not realized** (a competition not won, a commission withdrawn), and the month the work ended. Nothing is preselected unless the project was closed before, in which case its earlier answer is offered. The month defaults to this one; for a project that ended earlier, enter that month. It cannot lie in the future or before the project's Beginn; when the Beginn is still ahead, it is the Beginn's month. Both go into the Steckbrief, and a project that was not realized says so wherever it appears. Below them, the dialog says once what closing changes.
2. **What stays**: what this project should leave the office. ARCHOS offers a closed project's experience to every similar project later, in chat and on their [Similar projects](#similar-projects) page, so this step shows
   - **How ARCHOS finds it again**: the Bundesland, Gebäudeklasse, Bauweise, uses and kind of work it compares projects by. A fact still *open* makes the project harder to find; **Add in the brief** opens the intake wizard. A fact the brief does not ask of this project, such as the construction of a retaining wall, says *does not apply* and is not missing. The building class is derived rather than entered in the brief, so it is shown but not counted.
   - **What the office should keep**: the decisions and constraints the project memory holds. **Confirm** the ones that are right, and other projects cite them as confirmed by a person rather than as ARCHOS's reading. **Record a lesson** adds one in your words.
   - **Who was involved** („Wer war dabei"): the [Steckbrief](#the-steckbrief)'s period so far and its people, members already listed. Add whoever worked on it without an ARCHOS account, and functions where they are missing; after closing the Steckbrief is read-only.

   Confirming and recording need the right to edit the project memory (`project:memory:write`); without it the step shows what stays and you can still close. Nothing here is required: an incomplete profile is named, not enforced. After closing, the project memory is read-only, so this is the last moment to write to it.
3. **Clear out** („Ausmisten"): what the finished project no longer needs: working copies, superseded versions, duplicates, temporary and lock files, and drafts ARCHOS wrote that were never published. It looks only at files you may edit, and only at their names, folders, types, tags, summaries and version state; it does not read the files again. Only files that passed the upload check reach the AI; a file held in quarantine is never proposed. The list is marked as an AI proposal, with a reason for each file, or says that only fixed rules made it when the AI check is unavailable. Every file starts selected; deselect what should stay. Nothing is removed until you confirm. What you confirm goes to the project's Papierkorb for 14 days, in a folder „Ausgemistet ‹date›" inside the folder it came from, and can be restored from there. Either all of it goes or none of it: if moving one fails, everything is put back and the project stays open. **Close without removing anything** skips this step.

A closed project

- is **read-only**: nobody can upload, move, rename or delete files or folders, change the brief or the project memory, start a deep research or a task. ARCHOS does not offer deep research in a closed project, because a research run files its report into the project; in a chat, **Clarify** on an open finding and **Update report** on a finished run are replaced by a note saying so. Scheduled tasks are skipped, and resume when the project is reopened. A research run that was already running when the project closed finishes, and its report stays in its conversation. Organization admins are bound by this too.
- keeps its **Papierkorb** restorable for 14 days: the project's admins can restore a folder from it without reopening the project.
- stays **searchable**, and you can still **ask about it in chat**.
- is **readable by everyone in your office**, members of the project or not, so finished work becomes reference for the whole office. Folders with their own access list stay exactly as restricted as before: someone who sees the project only because it is closed sees none of them, even one whose list names them, except the ones every project member may read.
- says how and when it ended on its Overview, and opens every page with a line saying when its work ended and when it was closed in ARCHOS. Its files say „‹Projekt› · abgeschlossen" wherever they appear: the preview, the chat's sources, the download log.
- leaves the sidebar's project switcher, which lists where you work; you reach it from the projects list.

**Reopen project** makes it editable again, and visible only to its members; it asks once, because it takes the project away from everyone else in the office. How and when it ended are kept and offered again the next time it is closed, for a project reopened for a defect claim, say. You can still delete a closed project.

## Members and permissions

Someone who is not in the office yet needs an invitation first: type their whole address into **Mitglied hinzufügen** and choose **Ins Büro einladen** (for whoever may manage the office’s people), or invite them under **Organisation › Personen & Zugriff**, where open invitations are listed. The mail comes in your office's language. Once they have joined, give them a role in the project. People who manage the office are listed with **Immer Zugriff**: every project is open to them without a role.

The **Members** section of the project **Settings** page (`/app/projects/{id}/settings`) lists all organization members who have been assigned a project-level role via WorkOS FGA. Available roles:

| Role | Permission slug | Capabilities |
|------|----------------|--------------|
| Viewer | `project:view` | View the project and its documents |
| Editor | `project:edit` | Upload documents to the project |
| Admin | `project:manage` | Manage members, edit project name, delete project |

Members can be added or removed by any user with the `project:manage` permission. Organization admins bypass per-project checks entirely.

Source: `apps/workspace/bff/authz/projects.ts:7`, `apps/workspace/app/api/projects/[id]/members/route.ts:32`

## Navigating between projects

Open the project picker at the top of the rail under **Projekt** and choose a project, or open **Übersicht** at its foot for every project as cards ([the project overview](#where-the-app-opens-and-the-project-overview)). A card opens the project in the section you last used; its gear opens that project's Projekteinstellungen.

On desktop, project sections (Chat, Files, History, Jobs, Skills, Bürobibliothek, Settings) are reached via the left sidebar rail; on small screens by the same rail, opened as a drawer from the menu button at the top left.

**The same navigation on every page.** The rail (on a phone, behind the menu button) stands on every page of the app, also on the Postfach, the search, the Bürobibliothek, your profile and the organisation's pages. A page that belongs to neither a project nor Persönlich keeps the side you came from, with nothing of it highlighted; the bell, the magnifier or the Bürobibliothek lights instead when you are on its page. Moving between pages changes only the page, never the navigation around it.

**Resizing the rail.** Drag the rail's outer edge to set its width, anywhere between 200px and 420px; drag it in past the minimum and it folds to the 64px icon rail, drag back out and it returns to the width it had. A click on that edge still folds and unfolds it, as does the control in the rail's brand row. The edge is also a keyboard splitter: Tab to it, then ← / → resize by 16px (with Shift, 64px), Home and End go to the bounds, one more ← at the minimum folds it, and Enter or Space toggles. Both the width and the folded state are per-browser, kept in `localStorage` (`sidebar.width`, `sidebar.collapsed`), so they follow you between sections and sessions but not between devices.

The user's active project ID is stored in user preferences (upserted via `POST /api/user/preferences`).
