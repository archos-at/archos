# IFC models: the building in your project

> For architects and Bauträger using ARCHOS. What happens when you upload an IFC
> file, what the model gives you, and — just as important — what it does not
> cover.

## Uploading a model

Drop a `.ifc` (or `.ifczip`) into **Files**, exactly like a PDF. ARCHOS does not
treat it like a PDF: it reads the model, indexes every element with its
properties, quantities, materials and classifications, and writes a summary of
the building into the knowledge base.

While that runs the file shows **Modell wird gelesen…**. A typical single-building
model takes a few seconds; a large federated one takes longer. The card updates
itself — you do not have to reload to find out whether it finished — and when it
does, a message says the model has been read and the building can now be asked
about. A **Modell** entry appears in the project navigation at the same time.
Reading runs in the background and survives a server restart: a model is read
again from the start instead of staying at „wird gelesen“. When many models are
uploaded at once, each office's models are read in turn, so a large upload by
one office does not hold up another's.

Models above 250 MB are refused with a message rather than half-read. The limit
applies twice, and both times to the model itself: to the **uploaded file** as
it leaves your machine, and — for a `.ifczip` — to the model **inside** the
archive. A small archive holding a very large model is refused too, and the
message names the unpacked size, because that is the number you would have to
do something about. It is not a limit on the compressed copy the 3D view
downloads.

An archive has to contain exactly one `.ifc`. Two models in one `.ifczip` are
refused by name rather than one of them being picked for you.

## Opening a model

An `.ifc` opens like every other file, in the same view as a plan: click it in
**Ablage**, open it from an answer, or follow a link to it. On the page or
beside the chat, the building takes the place where a PDF shows its pages,
turnable, and the view works down to a 320 px wide pane.

A model opens on the **Grundriss** of its ground storey — the one at ±0,00 —
cut a metre above the floor, the way a plan is drawn. **Grundriss | 3D** at the
top left switches between that plan and the turnable building. In the
Grundriss a drag moves the sheet and never turns the building, and the wheel
zooms; **3D** keeps the cut, so you look into the storey from above, and
**Grundriss** comes back at the same height above the floor. A link that names
a view, a storey or a component opens there instead.

The tools stand in a rail at the building's right edge, square glyphs as in
the file view, each named with a short hint when you rest the pointer on it:

- **Messen** measures distances and areas, point by point (below). It is not offered on a
  phone, where a finger covers the point it would snap to. With a mouse, what
  it waits for, **Ersten Punkt anklicken** or **Nächsten Punkt anklicken**,
  follows the pointer, with **Esc** beside it; once measurements exist, their
  count and **Messungen löschen** stand beside it, left of the Schnitt slider
  when that is open. Two areas or more add up to a **Summe** there
  (**Summe 33,08 m²**), and so do two lengths or more that are not sides of an area.
- **Schnitt** cuts the building horizontally (below), or vertically in an
  elevation; a slim upright slider for its height, with the arrow for **Blick nach unten / oben** under it,
  stands beside it and leaves the building in view. In the Grundriss the cut
  is always on, so **Schnitt** only offers its slider there.
- **Begehen** walks through the building at eye height (below), in 3D only;
  what to do next stands beside it, **Auf einen Boden klicken, um dort zu
  stehen** and then **Ziehen zum Umsehen · W A S D zum Gehen · Esc beendet**.
- **Anmerkung** annotates the view you are looking at (below), when you may
  annotate.

When the properties or the annotations are open, the rail moves to their left.
In a narrow pane a sheet from the bottom takes the place of the rail until it
closes.

At the left edge, from a pane of 720 px up, the storeys stand from the top floor
down, each with its height (**EG ±0,00**), and under them the cut's height
above that storey's floor (**Schnitt +1,00**). One click shows that storey
alone, and the cut moves with you: from **EG** at +1,00 to **1. OG** lands at
+1,00 over the 1. OG floor. In 3D, a second click or **Alle Geschoße** shows the
whole building again; a Grundriss always shows one storey. A scale bar at the
bottom right of the Grundriss gives a round length, such as **2 m**, and
grows and shrinks as you zoom. A north arrow above it points to
true north when the file states it (its TrueNorth), and to the project's north otherwise.
Each room the Grundriss cuts through carries a stamp in its middle: its name
and, when the file publishes one, its net floor area, the same number as in
the Raumbuch. A room too small on screen for its stamp gets one once you zoom in.
A click on a stamp selects the room, which a click on its floor cannot: the
floor selects the slab beneath. The selected room's stamp shows inverted.
When the model has an IfcGrid, its axes run across the Grundriss as thin
dash-dot lines, each tagged in a circle at both ends (**1**, **2**, **A**, **B**).
A tag whose end lies off screen or under a panel waits at the edge of the free
space, on its line, so you can always tell which axis you are looking at.
In 3D and on the elevations the axes keep their tags only where they end on
screen; one cut off by the edge or a panel shows no tag there.
Between neighbouring parallel axes, at the end where their tags stand, the
Grundriss writes their distance in metres (**5,24**, **4,50**); a gap too
narrow on screen for the number shows it once you zoom in.
The elevations (**Nord**, **Süd**, **Ost**, **West** under **Ansicht**) mark each
storey as a dash-dot line across the building, with its height above the line
(**±0,00**, **+2,50**) and its name below. The grid axes the elevation looks
along stand as vertical lines through the building, tagged at the top.
In 3D the axes lie on the ground as thin lines the building hides where it
stands in front of them, with their tags at the ends; a tag the building
covers fades back once the view comes to rest.

While something is isolated, a pill above the bar says what, such as **Nur
Wände (12)** or **Nur AW 38**, and its × shows the rest again; what you hid stays hidden.

Under the building, in a pill of their own, sit **Letzte Änderung rückgängig machen**,
**Alle Bauteile wieder einblenden** once something is hidden, **Suchen**, **Einpassen**, and
the view menu: Draufsicht and the four elevations, Parallel, Durchsichtig,
**Bild speichern**, in the Grundriss **Grundriss als PDF speichern** and
**Grundriss als DXF speichern**, in a cut elevation **Schnitt als PDF speichern**
and **Schnitt als DXF speichern**, and **Ansicht kopieren**.

In 3D a small cube at the top right turns with the model and shows where you
look from: **Oben**, **N**, **S**, **O** and **W**. A click on a face turns the
view to it; the Grundriss has no cube, since it always looks from above.

**Suchen** (or `/`, or ⌘F / Strg+F while the model has the focus) drops a field
in at the top of the model. It finds components by name, class („Tür“ finds the
doors), storey, Kennzeichen or GlobalId; picking one selects it on its storey
and zooms to it, and with more than one hit the first row isolates them all
and zooms to them. Zooming to a component leaves the room around it in view,
beside any open panel; in 3D the camera looks down on it from at least 50°, so
the walls in front of it do not hide it. **Heranzoomen** does the same.
Esc closes the field and leaves the selection as it was.

Resting the pointer on a component outlines it and says what it is, with its
storey when the pane is wide enough. The pointer, a click and the right-click
look through rooms and openings to the component you see behind them, so
pointing at a room's floor finds the floor; a room itself is picked once only
rooms are shown, as after a search for Räume whose first row isolates them all.
Rooms are not drawn either: a room appears once you select it, from its stamp on
the Grundriss or from a search, or when only rooms are shown.
On the Grundriss the floor and its coverings stay quiet under a resting
pointer, since they lie under every room; a click still selects them, and a
room's stamp selects the room. A click names it in a small pill above the
bar and offers
**Fragen** ([below](#asking-questions-in-chat)), **Anmerkung** from a tablet up, and
**Eigenschaften**, which stays open while you click one component after
another and opens its property sets, quantities, materials and
classifications. Quantities stand under **Mengen** with their German names
(**Breite**, **Bruttofläche**, **Umfang**) and the unit the model declares for
each dimension (**470 mm**, **146,20 m²**); a quantity of a kind ARCHOS does not
know keeps the file's name and number. The panel opens beside the building
with the **Ausblenden / Isolieren** switches, or as a sheet from the bottom in
a narrow pane. The selected component keeps its own
colour under a tint of neutral ink, so a selected floor slab still reads as a
slab, and is outlined in that ink, the page's own in light and dark, never in a person's
colour or the viewer's blue, so a selection is never mistaken for someone's
annotation. Esc steps back one layer at a time: the measurement,
the open tool, the properties, the box, the selection.

Shift-click, or ⌘- or Ctrl-click, adds a component to the selection, and the
same click on a selected one takes it out again. With two or more, the pill
counts them (**3 Bauteile**) and offers **Isolieren**, which frames them,
**Ausblenden** and **×**, which clears the selection. A plain click goes back
to one component. ⌘-drag, or Ctrl-drag, draws a box and adds every component
that lies wholly inside it, as a window selection in CAD does, so a box around
the furniture leaves the floor and walls it crosses alone.

A right-click on a component selects it and opens a short menu, also by a long
press on a tablet or the context-menu key on the selected component:
**Eigenschaften**, **Fragen**, **Heranzoomen**, **Isolieren** (or **Rest wieder
zeigen**), **Alle Wände auswählen (12)**, which selects every component of its class in the
model so the pill can isolate them, and they stay isolated as you move between
storeys, or hide them all, **Box um Auswahl**, which cuts away everything outside a
box around the component and zooms to it, **Ausblenden** and **Auf dieser Höhe schneiden**, which puts the
Schnitt at the height you clicked. The box shows as **Box um …** at the bottom of the model;
its × or Escape takes it off again. Below them, and alone on empty space, sit
what concerns the whole view: **Alle Bauteile wieder einblenden**, **Box entfernen** and **Schnitt
entfernen** when you changed them, and **Ganzes Modell einpassen**. While measuring, the menu
ends the measurement instead. Dragging with the right button still pans; the
menu opens only when the button is released where it was pressed.

**Details** holds the file and the rarer tools. It leads with **Aus dem
Modell**: storeys, Bauteile, Räume, the IFC schema, and the net floor area *if
the export published one*. A quantity your export does not carry is left out
of that list rather than shown as `0`. Below it sit the tools, one row each:

| Row | Opens |
|---|---|
| **Struktur** | the spatial tree and the element list (below) |
| **Tabellen** | the Raumbuch and the Massenermittlung |
| **Modell prüfen** | the Anforderungsprüfung, in a project |
| **Anmerkungen** | the annotations on the model, with how many are open |
| **BCF** | download and import of the annotations as BCF |

A tool opens over the building, in the same view, never on another page; its
panel still carries the five tabs below, so no tool of the old model page is
gone. Beside the chat a tool takes the pane and Details closes, so the panel
has room; Esc or its own **✕** brings the building back.

The view shows one model, the file you opened. The model page's list of a
project's models is gone with the page: to switch models, open the other
`.ifc` in the **Ablage**. A tool that names another model, such as a step in
**Revisionen**, opens that model as its own file in the same view, so the
header, the Details and a copied link always belong to the model on screen.

While the model is still being read the view says so, and a file whose
extraction failed says that instead: the two are never the same message.

## Models in the Bürobibliothek

The same view opens in the org-wide **Bürobibliothek**: an `.ifc` uploaded there
shows the building, its **Aus dem Modell** figures and its tools as it does in
a project's Ablage. Only **Modell prüfen** is missing, because the
requirements belong to a project and the Bürobibliothek sits above all of them.

## The tools

The project's **Modell** entry and every model link (`?model=`) open the model
in this one view too. The tools below are the tabs of the panel the Details
rows open.

### Überblick

**Modellübersicht** — what the file says about itself: project, site and
building names, the IFC schema, which application exported it and when, plus
the counts and areas read from the model.

**Modellprüfung** — the validation report (below). Read it before trusting a
number. Each finding has a **Bauteile zeigen** action that highlights the
offending elements in 3D and puts that view in the address bar, so a finding is
something you can send someone.

**Projektangaben aus dem Modell** — the facts your project brief asks for, read
back out of the model: storeys above and below ground, the Fluchtniveau band,
the main use, the number of Nutzungseinheiten. Each one shows the evidence it
came from and how
confident it is. Nothing is written to the brief from here — **Über den
Assistenten übernehmen** takes them into the chat, where you confirm each change
the way you confirm every other proposed change to the project data. A derived
`Geschoße oberirdisch` picks a Gebäudeklasse, and a Gebäudeklasse decides what
the fire-safety answer is; that is not a value a page should set behind a
checkbox.

### Anforderungen

**Anforderungsprüfung** — the OIB rule catalogue run against the values your
model publishes. Per requirement: how many elements meet it, how many do not,
and how many **cannot be decided** because the model does not carry the value.

Three things this screen does deliberately:

- **Every row shows the threshold it applied**, not just the verdict —
  *"2h + b = 63 cm, Schwellwert 59–65 cm"*. You check the rule, not only the
  result.
- **"Nicht entscheidbar" has the same weight as a failure.** It is not a gap in
  the report; it is the reason the report is not finished. **Was dem Modell
  fehlt** turns those into a list of exact property paths to add in your CAD —
  add `Pset_WallCommon.FireRating` to 34 walls and two requirements become
  decidable.
- **A rule that did not apply says why.** "Gebäudeklasse nicht gesetzt" is
  fixable; hiding the row would make an under-configured project look clean.

**Manuell bestätigen** is for everything the model cannot settle. You read the
plan, or you ask the Brandschutzplaner, and you record that here with a note.
Two rules about it worth knowing:

- A confirmation **sits beside** the machine verdict, it does not replace it.
  Confirming a failing rule says "I know, and it is fine" — the next reader
  still sees what the model actually says.
- A confirmation is recorded **against the revision you looked at**. Upload a
  new one and the confirmation stays but is marked *älterer Stand*: it was true
  of the building you checked and says nothing about the one that replaced it.
  Re-confirm to carry it forward deliberately.

**Offene Punkte als BCF** hands the whole thing back to the tool the model
came from. The button downloads a BCF 2.1 file — the format ArchiCAD, Revit,
Solibri and BIMcollab all read — with one topic per requirement that still
has work in it. Open it in your CAD and each topic selects the elements it is
about: the two doors that are too narrow, the thirty-four walls with no fire
rating. The topic carries the threshold, the clause, what was read, and the
exact property paths to author.

Three details that matter in practice:

- **One topic per requirement, not per element.** Thirty-four walls missing a
  fire rating is one piece of work, and thirty-four issues would bury every
  other requirement.
- **Re-exporting after a new revision updates the same topics** rather than
  duplicating the list, because a topic's identity comes from the project and
  the requirement — not from the file you exported it from.
- **A requirement you confirmed manually arrives closed**, with your note as a
  comment. If the confirmation was made about an older revision it arrives
  open, and the comment says so — a signature does not silently follow the
  building into its next version.

There is no snapshot image in the file. ARCHOS renders your model in the
browser, so the server has no camera to take one with, and a blank thumbnail
would read as "nothing to see here".

It reads **no geometry**. Fluchtweglängen, Geländerhöhen, Brandabschnittsgrößen
and Belichtung per room are not checked at all, and the screen says so. This is
an *orientierende Prüfung* — not a Nachweis and not legal advice.

Ask in chat too: *"Prüfe das Modell gegen die OIB-Anforderungen"*, or
*"Was hat sich seit dem letzten Stand am Erfüllungsgrad geändert?"* — the second
reports only the requirements whose status moved, including one that stopped
being checkable because a re-export dropped a property. The first ends with a
link to the same BCF download, so you never have to come back to this page to
get the file.

### Struktur

**Räumliche Struktur** — the Project → Site → Building → Storey → Space tree.
Click a storey to filter everything else to it.

**Bauteile** — every element, searchable by name, tag or GlobalId and filterable by type. Click a
row to see its full property sets and quantities, and to highlight it in 3D.

### Mengen

**Raumbuch** — every room with its storey, area and volume, totalled per storey
and for the building, downloadable as a semicolon-separated CSV that opens
straight into Austrian Excel. Rooms that publish no area are **listed and
counted, never silently dropped**: the banner says how many rooms the totals
exclude, and each storey heading repeats it. A Flächenaufstellung that is short
by four rooms and does not say so is the one number in this product that could
do real damage.

**Massenermittlung** — one quantity (`NetSideArea`, `NetVolume`, …) summed per
element type, optionally split by material for a Kostenschätzung. Same rule:
each row states how many of its elements publish no value. **CSV** downloads
the table as shown, with the quantity and unit in its header, a column for the
elements without a value, and the notes
about missing values as its last lines.

### Revisionen

**Revisionen** — see below.

**Stände vergleichen** — see below.

### The 3D view

Drag to orbit, Shift-drag to pan, scroll to zoom, click to select. Scrolling
zooms into whatever is under the pointer and stops when the wheel stops; a
trackpad pinch zooms as far as your fingers spread. A drag turns the model
around the point you grabbed, or around the selected element when there is
one, and follows your hand without gliding on.
**Durchsichtig** ghosts everything that is not selected or highlighted, so a wall
inside a building is still findable.

Orbit is the least of it. The toolbar stands the model square and cuts it:

- **Draufsicht, Nord, Süd, Ost, West** snap the camera to the view from above,
  uncut, or one of the four elevations; the cut plan is **Grundriss**. **Nord** means looking *at* the north facade — you are
  standing to the north.
- **Parallel** switches off perspective, and picking any of those views
  switches it off for you. A plan in perspective is a picture: parallel walls
  converge and nothing on it can be measured. **Frei** hands perspective back.
- **Schnitt** cuts the building horizontally. It lands a metre above the floor
  of the storey you have selected — where a Grundriss is cut, high enough to
  pass through doors and windows, low enough to stay under the lintel — and the
  upright slider beside the rail moves it, up for higher. The number on top
  of the slider is the height the plane is actually at, in metres in the
  model's own coordinates. The arrow under it, **Blick nach unten / oben**,
  flips which half you keep.
  In an elevation (**Nord**, **Süd**, **Ost**, **West**), **Schnitt** cuts the
  building upright instead, parallel to what you look at and through its
  middle: a Gebäudeschnitt, with the half in front of you taken away. The
  slider then reads **Schnitttiefe**, the distance behind the building's near
  face, and has no arrow. Picking an elevation while a cut is on turns the cut
  to face it, so a Grundriss cut becomes the section. The section stays when you turn to **Frei**, which
  gives a section perspective; the Grundriss always cuts horizontally.

  The cut face is **filled**, as on a drawn plan: walls, slabs and columns the
  plane passes through in solid ink, windows and doors in white with their
  outline, and the element you selected in grey. Rooms are volumes, not
  solids, so they are never filled. Everything below the cut fades back toward
  the page, greyer, while the cut is on, so the cut stands out from what you look down on.
  Each component fades from the colour that covers most of it, so a blue couch
  with a white frame stays a faded blue and a wooden door does not turn dark from its handle;
  colours ARCHOS paints on the model itself, such as a check's findings, keep
  their colour. Each door the cut passes through gets its leaf and swing drawn
  in, as on a drawn plan, where the file states how it opens; a room's stamp
  steps aside from a swing that crosses its middle.
- **Messen** measures as the drawing view's tape does: click point after point,
  and each click adds a measured line to the chain. A click on the first point
  closes the chain into an area, filled and labelled in square metres (on a
  touch screen a tap within a finger's width of it does); Esc, a
  double click or a click on the last point ends the chain, and the next click
  starts a new one. In the Grundriss every point after the first takes the
  first one's height, so lines read as plan dimensions and an area is the floor
  area; in 3D an area lies in the plane of its corners, a wall or a roof. A
  snap that would land farther from the pointer than its own reach is ignored,
  so a click is measured where it was made. The cursor snaps to corners, edges and faces, and the marker
  shape says which — a square is a corner, a diamond an edge, a circle a point
  on a face. A measurement between two corners is a stronger claim than one
  between two faces, and you can see which you took.

  A skew measurement reads out three numbers: the straight line, the
  horizontal run and the vertical rise. That is deliberate — a diagonal's
  length answers neither "how wide" nor "how high", and those are the two
  questions anyone measures a building to answer. Measurements stay on screen
  while you orbit and clear when you say so or when you open another model.
  They do **not** travel in the link: they are working notes, not a view.
- **Begehen** puts you inside the building. Arm it, then click a floor: the
  camera glides down to 1.60 m above that spot, looking level the way you were
  looking, and the cut and the storey filter lift so the rooms have their
  walls and ceilings. Drag to look around, W A S D or the arrow keys to walk
  (the left and right arrows turn; Shift walks faster), the wheel to step;
  click another floor, a landing or the next storey to go there. A click on
  anything that is not a floor selects it as usual. Walls, railings and
  furniture stop you, and you slide along them; doors, openings and rooms let
  you through, and stairs and ramps carry you up and down.
  While you stand, the corner shows the storey you are on as a small plan,
  north up, with you as a dot and a cone for where you look; it redraws when
  stairs take you a storey up or down. Click a spot on it to go there on the
  same storey, still looking the same way.
  **Esc** or **Begehen** again glides back to where you started, with the cut
  as it was; switching to the Grundriss ends the walk too.
- **Bild speichern** saves what is on screen as a PNG, named for the model and
  stamped to the second. The captured frame is drawn at full detail — the
  shortcuts the viewport takes to stay smooth while you orbit are switched off
  for it — so the image is complete enough to attach to a Befund.
- **Grundriss als PDF speichern** and **Grundriss als DXF speichern**, in the
  view menu of the Grundriss, draw the floor you look at as a plan at the height
  of the cut: walls and columns cut, filled and hatched by type (in the PDF, where each type also
  keeps its own pen width, cut walls heaviest and furniture finest), what lies below in projection,
  windows and doors as plan symbols, and stair arrows. A stair gets its arrow
  when the file splits it into flights; a stair with several flights saved as
  one body gets none. A door swings the way the
  file states, on the door or else on its type (an IFC2x3 door style included);
  a door that states no operation stays drawn as it is. Each room the cut passes
  through is named with its net floor area, in its middle or, where a door
  swings or a wall runs there, beside it. What you hid stays out.
  The PDF is to scale: 1:100 on the smallest landscape sheet from A4 to A0 that
  holds the floor, 1:200 or coarser when none does, with the model, storey and
  scale in the corner and a scale bar. The DXF is in metres on the model's own
  coordinates, north up, so it lands where the model sits when you reference it
  in a CAD drawing; the room names are on their own layer, IFC-ROOMS.
- **Schnitt als PDF speichern** and **Schnitt als DXF speichern**, in the view
  menu of an elevation with the cut on, draw the building section you look at:
  what the plane cuts, filled and drawn heavy, and everything behind it in
  projection, read from the same side as on screen. What you hid stays out, and
  with one storey chosen only that storey is drawn. The PDF is to scale as the
  Grundriss is. In the DXF a height is the model's own elevation and the
  horizontal runs along the cut in the model's metres, so a level reads off it
  directly.
- **Ausblenden / Isolieren**, on the card of a selected component, take that
  component out of the way or keep only it. They are different moves:
  *Ausblenden* removes the slab in front of the stair, *Isolieren* removes
  everything that is not the stair. Both combine with a level filter rather
  than replacing it, so isolating a stair while filtered to the first floor
  shows you the part of the stair on that floor.

  *Isolieren* is a **switch, and it stays lit while it is on**. Press it again
  on the same component and the building comes back — only the isolation, so
  anything you had hidden beforehand stays hidden. Isolating a *different*
  component instead replaces the isolation rather than narrowing it, because
  "show me nothing but this" is a fresh question each time; two components at
  once would otherwise leave you with an empty screen.

  **Alle Bauteile wieder einblenden** appears in the toolbar as soon as
  anything is out of the way, and only then. It is a reset: it clears every
  hide and every isolation at once, which is what you want after eight of them
  and never after one. For one, use the switch itself, or **Letzte Änderung
  rückgängig machen** below.
- **Einpassen** re-frames the whole building without reloading it, or only what
  is isolated while something is. It resets the zoom in the Grundriss and the
  elevations too, and frames the model in the space the storey list, the tool
  rail and an open panel leave free. The Grundriss and the elevations fill that
  space as a drawing fills a sheet, with a narrow margin for the axis tags and
  level marks; opening the model and switching views frame them the same way.
  In 3D it looks at the building from the south-east, close enough that the
  whole building fills the free space with a small margin. With a horizontal
  cut it frames what the cut leaves, so a storey cut at +1,00 sits in the
  middle instead of under the roof it hides.
- **Letzte Änderung rückgängig machen** steps back through what you changed —
  the element you selected, the level you filtered to, the cut, the open tool, the
  model, and anything you hid or isolated. It sits beside Einpassen because the
  two answer the same question: Einpassen returns the camera, this returns the
  state. It never leaves the model.

  One press undoes one thing, in the order you did them: isolate a wall after
  filtering to a level, and the first press gives you the building back with
  the filter still on. Hiding counts as one press even though it does two
  things — the component comes back and its card re-opens together, because
  that is the state you were actually in.

  It does not undo a measurement; those have their own **Löschen**, the same
  reason they do not travel in the link. And what you have hidden is forgotten
  when you switch models: the identifiers are per file, so replaying them in
  another building would take away components you never touched.

  Your browser's own Back button deliberately does not do this: every element
  you clicked would be an entry in it, and pressing Back enough times would
  take you out of the building altogether.

On a tablet or a phone the same gestures are there under a finger: one finger
orbits, two pinch to zoom and move to pan, and lifting one of the two leaves you
still orbiting with the other. A tap selects. The bar wraps when the pane is
too narrow to hold it on one line; it never scrolls sideways.

The viewer needs **WebGPU** (Chrome and Edge today, Safari and Firefox depending
on version). Without it you get a short note in place of the picture and
*everything else on the page still works* — the structure, the elements, the
properties, the quantities, the schedules, and every answer the assistant gives.

A browser can also have WebGPU and still not be able to draw: a blocked or
blocklisted graphics driver, a virtual machine, a remote-desktop session, or an
interrupted download of a very large model. That produces the same kind of note
— what is missing, what is unaffected, and the technical reason underneath, so
a support message can quote it.

### Every view is a link

Which model, which tab, which storey, which element, what is highlighted,
whether x-ray is on — and the camera direction, the projection and the cut
height — make up the view, and a copied link carries it. Measurements and
anything you have hidden do not: those are working notes taken while reading,
and a link that arrives with three components silently missing is a link whose
recipient is looking at a different building from the one they think they are.

**Ansicht kopieren** is offered only where a link can open the model again: in
a project's **Ablage** and in the Bürobibliothek, not for a file in a chat or on
your own shelf. Every model card in an answer (the model, one element, a
Raumbuch, a requirement check, a comparison, the list of models) opens the
model beside the chat at the view the card shows; with Ctrl or ⌘ it opens the
Ablage in a new tab instead.

*"Schnitt bei +2,60 m, Blick nach Norden, diese drei Wände markiert"* is
something you send, not something you talk someone through. **Ansicht kopieren**
in the view menu copies the current one. That is what makes "the third wall on the left in the
ground floor" unnecessary: you send the wall.

### Annotations on the model

**Anmerkung** on the bar, or on the pill of a selected component, annotates
the view. Turn and cut the model to what you want to point out, select the
elements it is about, and choose **Anmerkung**. ARCHOS keeps the camera, the section, what is
selected and what is hidden, and a picture of the view. You then write the
annotation as on a drawing: one text field, where the first @ names whom it
goes to. With collaboration on, whoever can edit it hands it on with
„Weitergeben“ on its card; a Frist it already has shows as its date.

It is the same Anmerkung as on a plan. It has the same inbox row, Frist
reminder, mentions, thread and Protokoll, and it appears in the project's
Offene Punkte. Its number pin sits in the model. **Go to view** brings back
the camera, the cut and the selection. If the model no longer has some of the
elements, ARCHOS says how many are missing instead of hiding it. A link to
one annotation (`?mark=`) opens the model at that view.

When the model gets a new Fassung, an open annotation can go on with it, the
same way as on a drawing. Its view keeps the camera and the cut, but only the
elements the new model still has. The earlier view stays in the annotation's
history.

### Annotations as BCF

**BCF**, a row in Details and a menu in the annotation list, exchanges the annotations with Revit, ArchiCAD,
Solibri, BIMcollab and any other tool that reads BCF.

- **Download** writes the open annotations, or all of them, as a `.bcfzip`.
  Choose BCF 2.1, which most tools read, or 3.0. Each annotation becomes a
  topic with its replies as comments, its views with their pictures, its
  Zuständige by email and its Frist. Annotations the agent only proposed stay in
  the office.
- **Import a BCF file …** brings a file back. A topic ARCHOS already has, one
  it exported or one imported before, gets only the comments and views it
  lacks. It also closes the annotation if the file closed the topic after the
  last change here. A file never reopens an annotation: if the other tool still
  says open, ARCHOS keeps its own status and says so. A new topic
  becomes a new annotation. Nothing is imported twice, so importing the same
  file again changes nothing. The summary says how many topics are new,
  updated, unchanged or skipped, and names the annotations worth a look: a
  status kept here, an assignee or due date not taken, elements the model
  lacks, something shortened or a picture left out. It also warns when the
  file was made for another IFC model.
- The scope shows how many annotations it holds. When none is open, choose
  all annotations to download the closed ones.

**A BCF file in the project's files.** BCF files usually arrive by mail or get
dropped into **Files**. A `.bcfzip` (or `.bcf`) is kept there like any file,
under the same flag as IFC models, but ARCHOS does not read it as a document:
it is stored, not indexed. Opened, it shows as a BCF file with
**Bring onto _model_**. With one model in the project, that button brings the
topics straight onto it; with several, you choose the model; with none, ARCHOS
says to upload the model first. It is the same import as **Import a BCF file …**
in the annotation list, with the same summary, and **Open annotations** in the
summary opens the model at the first annotation the file made or added to.
The agent can do the same: it proposes the import, and it runs when you accept.

**What does not come across:**

- A topic without a view is skipped, because an annotation on the model needs
  a place.
- Someone who is not in the office, or who may not open the model, is not made
  the Zuständige. Their name is shown under the annotation's first message,
  with any type, status or due date ARCHOS could not take as the file had it.
  Topics and comments come in under the name of whoever imported them, with
  the original author and date shown as „Name (BCF)“.
- A file brings at most 500 topics, and each topic its newest 10 views.
- BCF 2.1 allows a field of view only from 45 to 60 degrees. A wider view goes
  out narrower, and 3.0 keeps it.
- ARCHOS has not yet opened its own files in ArchiCAD, Revit or Solibri. The
  files follow the buildingSMART schemas, and every export is checked against
  them.

## Asking questions in chat

Once a model is readable, an empty chat in that project offers two questions
about **your building** — marked with the model glyph — ahead of the usual
Richtlinien examples. They are there because nothing else on that screen tells
you the building can be counted and checked at all; clicking one fills the
composer, it does not send.

In a project chat, ask about the building the way you would ask a colleague:

- *"Wie viele Außenwände gibt es im Erdgeschoß?"*
- *"Netto-Grundfläche pro Geschoß?"*
- *"Welche Wände haben keine Feuerwiderstandsklasse hinterlegt?"*
- *"Welchen U-Wert haben die Fenster?"*
- *"Welche Türen sind als Fluchttür gekennzeichnet?"*

These are answered by **querying the model**, not by reading text about it — the
counts and sums are computed, not estimated. When the answer is about specific
parts of the building, the assistant shows them highlighted on the 3D model,
right in the answer.

That highlight covers the **whole** set, not a sample of it. If the answer is
about 420 external walls, all 420 light up: the card carries the same query the
count came from and the browser re-runs it against the model, rather than
carrying a list of element numbers that would have to fit inside the reply.
Each group in the legend has its own colour — red for a breach, amber for
something the model cannot decide, green for what passes.

**Element names in an answer are links.** When the assistant names a wall, the
name is a chip — click it and the model opens with that wall selected,
highlighted and, where it helps, with everything else ghosted. It goes the other
way too: **Fragen** in a clicked element's pill asks about exactly that element,
carrying its GlobalId so the assistant queries the same one you are looking at
rather than one it guessed from a description. Beside a chat the element waits
above the composer as „Bauteil · <Name>“ for the question you type; on the page
it opens your conversation about the model beside it.

The assistant can also answer with a **card**: a Raumbuch for one storey, one
element with its property sets, or the diff between two revisions. Those cards
carry only an identifier — the numbers on them are fetched from the model when
they render, so the assistant cannot state a floor area at all, and every row
links into the model at that element.

Questions about *regulations* ("was verlangt OIB 2 für Fluchtwege") are answered
from the OIB corpus as before. A question that combines the two — "which of my
walls fall short of what OIB 2 requires" — uses both: the requirement comes from
the Richtlinie, the elements come from the model.

## Modellprüfung — why your model is checked

A BIM model is whatever your authoring tool exported, and the common defects are
silent. Elements assigned to no storey are missing from every per-storey figure.
Rooms with no published area make an area total quietly short. None of that stops
an answer from appearing; it stops the answer from being true.

So ARCHOS checks the model once and reports what it finds, grouped into five
stages:

| Stage | Looks for |
|---|---|
| Schema | Missing or superseded IFC version |
| Identität | Missing, duplicated or malformed GlobalIds |
| Räumliche Struktur | Elements in no storey, rooms without a storey, storeys without a height, two storeys at the same height |
| Property Sets | Elements without their standard `Pset_*Common`, models with only application-specific sets |
| Vollständigkeit | Rooms without an area, elements without a name, materials or classification |

**Errors** mean an answer can be wrong. **Warnings** narrow what can be
answered. **Notes** mark information that is absent — a model without
classifications is not broken, it just cannot answer questions about
classifications.

When a model has structural gaps, the assistant says so in the answer itself:
*"Hinweis zum Modell: 43 Bauteile sind keinem Geschoß zugeordnet und fehlen
daher in jeder geschoßweisen Auswertung."* That sentence is not boilerplate —
it appears only when it applies.

## Revisions

Upload `Haus-A_V2.ifc` next to `Haus-A.ifc` and the **Revisionen** tab shows them
as one series rather than two files. ARCHOS reads the revision marker out of the
file name — `_V2`, `-rev3`, `(2)`, a trailing date stamp — so the sequence
appears without anyone maintaining it. Names that are merely similar are *not*
merged: `Bauteil 2.ifc` and `Bauteil 3.ifc` stay two buildings, because reporting
one as a 340-element deletion of the other would be worse than showing no
timeline.

Each step carries what changed between it and the one before: elements, rooms,
storeys, net floor area and the Modellqualität score, signed. Those come from the
stored summaries, so the whole timeline costs nothing to show — and `±0` means
*measured and unchanged*, while `—` means one of the two revisions publishes no
such figure. A revision that failed to parse says so instead of reporting a total
loss.

They are deltas between two **exports**, not between two buildings: an office
that re-exports with a different mapping can move hundreds of elements without
touching the design. That is why the element-level comparison is one click away
rather than replaced by these numbers.

## Comparing revisions

Use **Mit … vergleichen** on a timeline step, **Stände vergleichen** for any two
models, or ask in chat: *"Was hat sich gegenüber dem letzten Stand geändert?"*

The comparison matches elements by their **IFC GlobalId**, which survives
re-export. A model re-exported with no changes reports no changes, even though
every internal number in the file is different. What you get is:

- **Neu** — elements that were not in the older version
- **Entfallen** — elements that are gone
- **Geändert** — with the actual before/after values: a wall that moved storey,
  a fire rating that dropped from REI 90 to REI 30, an area that grew by 1.5 m²
- **Unverändert** — the count

This is the question two file versions cannot answer: a drawing redone from a changed
model looks different everywhere and identical where it matters.

## What ARCHOS does not do with your model

- **It never changes it.** There is no authoring, no repair and no migration
  path. The file you uploaded is the file that stays.
- **It does not verify geometry.** Clash detection, IDS conformance and
  buildingSMART certification are not part of this. The checks above are about
  whether the model can answer questions, not whether it is certifiable.
- **It does not replace your own review.** Every number is traceable to the
  element it came from — use that, do not take the summary on faith.
