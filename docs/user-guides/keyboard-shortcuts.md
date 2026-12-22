# Keyboard shortcuts

ARCHOS can be driven from the keyboard: open the search, jump between
sections, and work the composer without reaching for the mouse. Press **?**
anywhere in the app to see the full set — the cheatsheet is generated from the
same registry the app binds, so it is never out of date with what actually works.

## Two gates

Shortcuts are only active when both of these allow it:

1. **An organization.** The shortcuts navigate inside one, so a session without
   an organization (onboarding, a break-glass session) never mounts the client
   code and no key listener exists.
2. **Your own preference.** Profile → *Keyboard shortcuts* is a per-device toggle,
   default on. Turned off, the app registers zero key listeners and does not
   render the cheatsheet. The search window stays, because the magnifier in the
   sidebar opens it too.

Plain-key shortcuts never fire while you are typing (in a text field, a text
area, a select, or any editable region) and never while a modifier is held, so
they cannot swallow what you meant to type. ⌘K is the one exception and works
everywhere.

## General

| Shortcut | What it does |
|---|---|
| **⌘K** / **Ctrl+K** | Open (or close) the search |
| **?** | Show the shortcuts cheatsheet |
| **Esc** | Close a dialog, panel or menu |

The modifier is shown as **⌘** on Apple platforms and **Ctrl** everywhere else;
the cheatsheet resolves it for the machine you are on.

## Jumping around (`g` then a key)

Press **G**, release it, then press the destination key within a second and a
half. The destinations are the sections of the navigation rail, and the search
page with its filters:

| Sequence | Destination |
|---|---|
| **G** then **P** | All projects |
| **G** then **O** | Organization |
| **G** then **C** | Ask ARCHOS (chat) |
| **G** then **W** | Skills |
| **G** then **F** | Files |
| **G** then **K** | Knowledge |
| **G** then **H** | History |
| **G** then **A** | Bürobibliothek |
| **G** then **I** | Inbox |
| **G** then **S** | Project settings |

Rows for sections your organization has not enabled do not appear in the
cheatsheet and their keys do nothing — the sheet always shows your set, not a
generic one.

Section jumps open that section of the project you are currently in. Outside a
project there is nothing for them to open, so they do nothing rather than
guessing a project for you. *All projects*, *Organization*, *Bürobibliothek* and *Inbox*
are org-wide doorways and work from anywhere.

A second key that is not bound simply cancels the sequence. Nothing navigates
unless you asked for it.

## In the chat

| Shortcut | What it does |
|---|---|
| **Enter** or **⌘Enter** | Send the message |
| **Shift+Enter** | New line; in a list item (`- `, `1. `) the next item, on an empty item the end of the list |
| **Ctrl/⌘+Shift+Space** | Dictate: tap to start and stop, hold to talk |
| **@** | Mention a colleague (where collaboration is enabled) |
| **1**–**9** | Pick a numbered option when ARCHOS asks you to choose |

While the mention picker is open it owns the navigation keys: ↑/↓ move the
selection, Tab or Enter inserts the name, and Escape dismisses the picker without
closing the chat around it. Enter never sends a message while the picker is open.

On a phone or tablet without a keyboard, Enter starts a new line and the send
button sends.

## In the inbox

While the inbox is open (and you are not typing in a field), it can be worked
without the mouse:

| Shortcut | What it does |
|---|---|
| **J** / **K** | Move to the next or previous item |
| **Enter** | Open the item (and mark it read) |
| **E** | Archive the item (Undo stays on offer for a few seconds); under *Archived*, restore it |
| **U** | Mark the item read, or unread again |

## In the E-Mail-Eingang

While a project's E-Mail-Eingang is open (and you are not typing in a field).
Listed in the cheatsheet only for offices with project mail:

| Shortcut | What it does |
|---|---|
| **J** / **K** | Next or previous mail |
| **Enter** | Open the mail |
| **X** | Select the mail for a bulk action (never a mail that poses as someone) |
| **Space** | Preview the attachment |
| **E** | Review and file, and in its overview: file („Einordnen“, in der Übersicht „Ablegen“) |
| **⌫** | Dismiss the mail |

## In a model

While an IFC model is open and the pointer is over it
([the model guide](bim-models.md) has the rest):

| Shortcut | What it does |
|---|---|
| **Shift** or **⌘** / **Ctrl** held while clicking | Add a component to the selection, or take it out |
| **⌘** / **Ctrl** held while dragging | Select every component wholly inside the box |
| **Shift** held while dragging | Pan instead of orbit (3D) |
| **F** | Fit the whole model |
| **W A S D**, **↑ ↓** | Walk, while **Begehen** stands you on a floor; **Shift** walks faster |
| **← →** | Turn, while walking |
| **Enter**, **Space** | Set a measuring point where the cursor rests, while **Messen** is on |
| **Esc** | One step back: the measuring chain, the tool (walking ends where it began), the selection |

## The search window

⌘K and the magnifier at the top of the sidebar open the same window. The field
finds files, chats and projects across the whole office, also from inside a
project, and the line under it narrows to one kind (Alles, Dateien, Chats,
Projekte) and says where it searches („im ganzen Büro“). Inside a project that
project's hits come first among equally good ones („dieses Projekt bevorzugt“).
Superseded revisions are left out; when only one of those matches, the window
says so and opens the search page with it. Before anything is typed the window
lists the documents and hits you opened last (kept in this browser, per person
and office), then where to go next (chat, files, automation, inbox,
Bürobibliothek), a new project and all projects. The organisation, the profile,
the theme and sign-out appear once you type their name. A page whose name holds
the typed words whole („Projekte“ for „Alle Projekte“) comes first and Enter
opens it; one that only begins so („Büro“ for „Bürobibliothek“) comes after the
hits, and is chosen when there are none. Sign-out and the theme switch run only
when you move to them or type their whole name.
With hits, the last row opens all of them on the search page with its filters,
narrowed to the chosen kind (⌘↵ from any row, and from an empty field the page
as it is); that page has no entry in the sidebar any more. Projects are found by typing.

### What you can type

Every word counts: a file is found by its name only when the name holds all of
them, in any order, with `-`, `_` and `.` between them read as spaces
(„FZK Haus“ finds `AC20-FZK-Haus.ifc`). The window, the search page and the
agent also read a few marks, show what they read as chips under the field
(„Gelesen als: Dateityp IFC ×“), and take a chip's mark out of the field when you
click its ×:

| Typed | Read as |
|---|---|
| `*.ifc`, `.ifc`, `typ:ifc`, `IFC-Dateien` | only files of that type; alone, every such file, newest first |
| `EP-0*`, `AC20*` | names like it: `*` is any run of letters, `?` inside a word one letter |
| `"Grundriss EG"` (also „…“) | exactly these words in this order, in the name, the summary or the passage shown |
| `-Entwurf` | nothing whose name or summary says it, nor a passage that does |
| `-*.pdf`, `-typ:pdf` | no files of that type |
| `projekt:Holzbau` | only that project (part of its name is enough) |
| `von Thomas` | uploaded by everyone in the office called Thomas; a name nobody has stays a word |

When nothing matches only a file type, the window says so plainly („Im ganzen
Büro liegt keine IFC-Datei.“). Hits that hold none of the words but say
something similar come last, under „Nur sinngemäß ähnlich“, and the count
names them apart („3 Treffer · 52 sinngemäß ähnlich“).

## For maintainers

The bindings and the cheatsheet share one source of truth,
`apps/workspace/ui/components/shell/shortcuts.ts`. Its navigation half is derived
from `project-sections.ts` — the same module the rail renders — via
each section's `shortcutKey`. Adding a section with a `shortcutKey` therefore
gives it a working jump and a cheatsheet row (with the rail's own label and icon)
in one step, and a flag-gated section disappears from the sheet exactly when it
disappears from the rail. Shortcuts implemented elsewhere (the composer's, the
choice prompt's, Radix's Escape) are declared in the registry with an `owner`, so
the sheet can document them honestly without the shell pretending to bind them.
