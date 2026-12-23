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
