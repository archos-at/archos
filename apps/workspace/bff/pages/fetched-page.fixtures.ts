/** What a fetch answers for one page, with every tag its Markdown knows here; nothing in it is a real page. */
export const FETCHED_PAGE = `Here is the result of "fetch" for the Page with URL https://app.example.com/p/1 as of 2026-12-15T16:50:32.370Z:
<page url="https://app.example.com/p/1" icon="x">
<ancestor-path>
<parent-data-source url="collection://83" name="P"/>
</ancestor-path>
<properties>
{"Titel":"Jour fixe","Aufgaben":["https://app.example.com/p/a","https://app.example.com/p/b"],"Teilnehmer":["user://5d"],"Links":"","Typ":"Intern","Fertig":"__YES__","Erstellt":"2026-10-29T22:17:14.840Z","date:Datum:end":"2026-12-15T16:48:00.000Z","date:Datum:is_datetime":1,"date:Datum:start":"2026-12-15T15:31:00.000Z","Formel":"formulaResult://x","url":"https://app.example.com/p/1"}
</properties>
<iconMetadata>{"type":"emoji"}</iconMetadata>
<content>
<callout icon="💡" color="yellow_bg">
**Zuerst lesen:** Hier steht alles.

- a
- b
</callout>

<callout icon="⚡" color="yellow_bg">
Datenbanken
</callout>

<callout icon="icons/warning_red">
Achtung
</callout>

<page url="https://app.example.com/p/2">
Aufgaben
</page>

<b>Verantwortlich:</b> <mention url="user://3f/x@y.z">Anna Muster</mention> (die) <b>Frist:</b>bald
x<b>(fett)</b> und <b>a</b><i>b</i>

- eins
  <toggle>
  Innen

  Text \`<b>kein Tag</b>\` und \\<u> bleibt
  </toggle>
- zwei am <date start="2026-12-17" />.

<toggle heading="h2" color="red">
Mehr [dazu]

- [ ] offen

<quote color="purple_bg">
Zitat

- kind

<callout icon="💡">
tief
</callout>
</quote>
</toggle>
<columns>
<column ratio="50">
links
</column>
<column ratio="50">
## rechts

<image source="notion-file-block://a/b?space_id=1&amp;name=Schnitt%20A.png">Schnitt</image>
</column>
</columns>
<table header-row="true">
<colgroup><col width="1" /></colgroup>
<tr>
<td>A</td>
<td>B|C</td>
</tr>
<tr>
<td>1<br />2</td>
<td><b>x</b></td>
</tr>
</table>

![Plan](notion-file-block://c/d?name=plan.pdf)

<todo checked="true">
fertig
</todo>
<todo checked="false" color="red">
offen
</todo>
<ol type="a">
<li>
eins

- kind
</li>
<li>zwei</li>
</ol>
<equation>a < b</equation>
<table-of-contents color="gray" />
Quelle [^https://example.com/x]. Zeile<br />zwei
<p />

\`\`\`html
<b>code</b>


\`\`\`
</content>
</page>

<parent-data-source-schema url="collection://83">
CREATE TABLE
</parent-data-source-schema>`


/** The same, as pages in use answer it: code in tags, marks cut into pieces, icons, colours, bare mentions and loose cells. */
export const FETCHED_WORKING_PAGE = `Here is the result of "fetch" for the Page with URL https://app.example.com/p/9 as of 2026-12-20T08:00:00.000Z:
<page url="https://app.example.com/p/9" icon="🧭">
<ancestor-path></ancestor-path>
<properties>
{"title":"Ablage","Kurz":"Namen wie <code>JJJJMMTT_Typ</code>.<br />Mehr bei <mention url=\\"https://app.example.com/p/8\\">Regeln</mention> und [hier](https://example.com)","Stand":"Gilt"}
</properties>
<iconMetadata>{"type":"emoji","emoji":"🧭"}</iconMetadata>
<content>
<callout icon="📌" color="gray_bg">
<span color="gray">Steht in </span><span color="gray"><code>ABLAGE.md</code></span><span color="gray">, Teile mit </span><span color="gray"><code>_</code></span><span color="gray">.</span>

<b><span color="gray">Diese Liste</span></b><span color="gray"> wächst.</span>
</callout>

## Ordner <code>01_Plan & Text</code>

<i>Von \\[Start\\] bis \\[Ende\\], \\~4 Wochen.</i>

- <b>Benennung:</b> <code>JJJJMMTT_Typ</code>, z. B. <code>20261014_Bericht.pdf</code>
- <b><code>-</code></b><b>:</b> trennt Wörter
  - <b>Achtung </b><b><code>## Titel</code></b> bleibt Text

> 👉 Siehe <code>[Name](Ziel)</code> und <code>\`x\`</code>

Der Tag <code><page></code>, auch <code><b>fett<\\/code></code>, und <mention url="https://app.example.com/p/7" />.

<table fit-page-width="true" header-row="true">
<tr>
<td>
Name
</td>
<td>
Wo
</td>
</tr>
<tr>
<td>
<code>a|b</code>
</td>
<td>
<mention url="collection://5d-6e" />
</td>
</tr>
</table>

<toggle heading="h3">
Schritte

1. <mention url="https://app.example.com/p/6">Aufgaben</mention> → <span color="purple_bg">Meine</span>
</toggle>

<database url="https://app.example.com/p/5" data-source-url="collection://7f" inline="true">
Quellen
</database>
</content>
</page>

<parent-data-source-schema url="collection://83">
<sqlite-table>
CREATE TABLE
</sqlite-table>
</parent-data-source-schema>`

/** One of every block, as a page made for this was answered. */
export const FETCHED_EVERY_BLOCK = `Here is the result of "fetch" for the Page with URL https://app.example.com/p/1 as of 2026-12-23T17:54:56.472Z:
<page url="https://app.example.com/p/1" icon="🧪">
<ancestor-path></ancestor-path>
<properties>
{"title":"Jeder Block"}
</properties>
<iconMetadata>{"type":"emoji","emoji":"🧪"}</iconMetadata>
<content>
Diese Seite prüft, ob alles mitkommt: <b>fett</b>, <i>kursiv</i>, <s>durch</s>, <u>unterstrichen</u>, <code>code mit | Strich</code>, <b>fett mit </b><b><code>code</code></b><b> darin</b> und <span color="red">rot</span>.

<table-of-contents />

<columns>
<column ratio="50">
## Links

- Erster Punkt
  - Unterpunkt mit <code>pfad/datei.md</code>

- [x] Kein Haken, nur Text

<callout icon="📌" color="yellow_bg">
Hinweis in der Spalte

- mit Liste
</callout>
</column>
<column ratio="50">
## Rechts

<image source="notion-file-block://a1/b1?space_id=1&name=grundriss-skizze.svg">
Skizze der Wohnung
</image>
</column>
</columns>

<toggle heading="h2">
Aufklappbare Überschrift

Text darunter

1. eins
2. zwei
</toggle>

<toggle>
Einfacher Aufklapper mit <b>fett</b>

- [ ] offen
- [x] erledigt
</toggle>

<tabs>
<tab icon="🏠">
Erster Reiter

Inhalt des ersten Reiters
</tab>
<tab>
Zweiter Reiter

Inhalt des zweiten Reiters
</tab>
</tabs>

<table fit-page-width="true" header-row="true">
<tr color="gray_bg">
<td>
Raum
</td>
<td>
Fläche
</td>
</tr>
<tr>
<td>
Wohnen
</td>
<td color="green_bg">
24,5 m²
</td>
</tr>
<tr>
<td>
Bad<br />mit Dusche
</td>
<td>
<code>6,1</code>
</td>
</tr>
</table>

| Plan | Index |
| --- | --- |
| Grundriss EG | B |
| Schnitt <code>A-A</code> | C |

<quote color="purple_bg">
Ein Zitat<br />über zwei Zeilen
</quote>

$$
U = \\frac{1}{R_{si} + \\sum R + R_{se}}
$$

Inline-Formel $a^2 + b^2$ und ein Datum <date start="2027-01-15" />.

<synced-block url="https://app.example.com/p/1#3">
Synchronisierter Absatz mit <b>fett</b>
</synced-block>

<file source="notion-file-block://a2/b2?space_id=1&name=stueckliste.csv">
Stückliste
</file>

<bookmark source="https://example.com">
Lesezeichen
</bookmark>

<embed source="https://www.openstreetmap.org/export/embed.html?bbox=16.36%2C48.20%2C16.38%2C48.21">
Karte
</embed>

---

\`\`\`ts
const u = \`Wert \${1 / r}\`
// <b>kein Tag</b>
\`\`\`

<page url="https://app.example.com/p/2">
Unterseite Technik
</page>

Letzte Zeile mit einem [Link](https://example.com) und Emoji 🎉.
</content>
</page>`
