const mark = (text: string): string => `<![if !supportLists]><span style='mso-fareast-font-family:Calibri'><span style='mso-list:Ignore'>${text}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>`
const officePoint = (list: string, level: number, sign: string, text: string): string =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${level * 36}.0pt;text-indent:-18.0pt;mso-list:${list} level${level} lfo1'>${mark(sign)}${text}<o:p></o:p></p>`

export const OFFICE_DOCUMENT = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15"><title>Entwurf</title><style><!-- p.MsoNormal {margin:0cm;} @list l0 {mso-list-id:1;} --></style></head><body lang=DE><!--StartFragment-->
<h2 style='mso-list:l2 level1 lfo3'>${mark('2.1')}Baubeschreibung<o:p></o:p></h2>
<p class=MsoNormal>Der Neubau hat <b>drei</b>
Geschosse.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
${officePoint('l0', 1, '·', 'Keller')}
${officePoint('l0', 2, 'o', 'Technik')}
${officePoint('l0', 1, '·', 'Dach')}
${officePoint('l1', 1, '1.', 'Erstens')}
${officePoint('l1', 2, 'a.', 'davon')}
${officePoint('l1', 1, '2.', 'Zweitens')}
<table class=MsoTableGrid border=1><tr><td width=200><p class=MsoNormal><b>Raum</b><o:p></o:p></p></td><td><p class=MsoNormal>Offen<o:p></o:p></p></td></tr><tr><td><p class=MsoNormal>Aula<o:p></o:p></p><p class=MsoNormal>Nord<o:p></o:p></p></td><td>${officePoint('l0', 1, '·', 'Rinne')}${officePoint('l0', 1, '·', 'First')}</td></tr></table>
<!--EndFragment--></body></html>`

export const TYPED_OFFICE_LIST = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><p class=MsoListParagraph>·&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Keller</p><p class=MsoListParagraph>1.&nbsp;&nbsp;&nbsp;&nbsp;Erstens</p><p class=MsoListParagraph>2.&nbsp;&nbsp;&nbsp;&nbsp;Zweitens</p></body></html>`

const onlinePoint = (tag: 'ul' | 'ol', level: number, text: string, start = 1): string =>
  `<div class="ListContainerWrapper SCXW1 BCX8"><${tag} class="BulletListStyle1 SCXW1 BCX8" role="list" start="${start}"><li data-listid="${tag}" data-aria-posinset="1" data-aria-level="${level}" role="listitem" class="OutlineElement Ltr SCXW1 BCX8"><p class="Paragraph SCXW1 BCX8"><span data-contrast="auto" class="TextRun SCXW1 BCX8"><span class="NormalTextRun SCXW1 BCX8">${text}</span></span><span class="EOP SCXW1 BCX8" data-ccp-props="{}">&nbsp;</span></p></li></${tag}></div>`
export const ONLINE_DOCUMENT = `<html><body><!--StartFragment--><div class="OutlineElement Ltr SCXW1 BCX8"><p class="Paragraph SCXW1 BCX8"><span class="TextRun SCXW1 BCX8">Offen ist</span><span class="EOP SCXW1 BCX8">&nbsp;</span></p></div>${onlinePoint('ul', 1, 'Keller')}${onlinePoint('ul', 2, 'Technik')}${onlinePoint('ul', 1, 'Dach')}${onlinePoint('ol', 1, 'Erstens')}${onlinePoint('ol', 1, 'Zweitens', 2)}<!--EndFragment--></body></html>`

export const DOCS_DOCUMENT = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><h2 dir="ltr" style="line-height:1.38;"><span style="font-size:16pt;font-weight:400;">Stand</span></h2><p dir="ltr"><span style="font-weight:400;font-style:normal;">Der Rohbau ist </span><span style="font-weight:700;">fertig</span><span style="font-weight:400;">.</span></p><br /><ul style="margin-top:0;"><li dir="ltr" style="list-style-type:disc;" aria-level="1"><p dir="ltr" role="presentation"><span style="font-weight:400;">Keller</span></p></li><ul><li dir="ltr" aria-level="2"><p dir="ltr" role="presentation"><span style="font-weight:400;">Technik</span></p></li></ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span style="font-weight:400;">Dach</span></p></li></ul><ul style="padding-inline-start:28px;"><li dir="ltr" role="checkbox" aria-checked="false" aria-level="1"><img src="data:image/png;base64,iVBORw0KGgo=" width="18px" height="18px" alt="unchecked" aria-roledescription="checkbox" /><p dir="ltr" role="presentation"><span style="font-weight:400;">Statik prüfen</span></p></li><li dir="ltr" role="checkbox" aria-checked="true" aria-level="1"><img src="data:image/png;base64,iVBORw0KGgo=" width="18px" height="18px" alt="checked" aria-roledescription="checkbox" /><p dir="ltr" role="presentation"><span style="font-weight:400;text-decoration:line-through;">Vermessen</span></p></li></ul><div dir="ltr" style="margin-left:0pt;" align="left"><table style="border:none;"><colgroup><col width="301" /><col width="301" /></colgroup><tbody><tr style="height:0pt"><td><p dir="ltr"><span style="font-weight:700;">Raum</span></p></td><td><p dir="ltr"><span style="font-weight:700;">m2</span></p></td></tr><tr style="height:0pt"><td><p dir="ltr"><span style="font-weight:400;">Aula</span></p></td><td><p dir="ltr"><span style="font-weight:400;">210</span></p></td></tr></tbody></table></div></b><br class="Apple-interchange-newline">`

export const SPREADSHEET = `<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=Generator content="Microsoft Excel 15"><style><!--table {mso-displayed-decimal-separator:"\\,";} .xl65 {mso-number-format:"\\#\\,\\#\\#0"; white-space:normal;} --></style></head><body link="#0563C1"><table border=0 cellpadding=0 cellspacing=0 width=240 style='border-collapse:collapse;width:180pt'><!--StartFragment--><colgroup><col width=80 style='mso-width-source:userset;width:60pt'><col width=80 span=2></colgroup><tr height=20><td height=20 class=xl65>Raum</td><td class=xl65 align=right>Fläche</td><td>Notiz</td></tr><tr height=20 style='display:none'><td>verborgen</td><td align=right>1</td><td></td></tr><tr height=40><td class=xl65>Aula</td><td align=right>1.210,50</td><td class=xl65>hell<br>
    hoch</td></tr><tr><td>Bad 2*3*4</td><td align=right>12</td><td></td></tr><!--EndFragment--></table></body></html>`

export const MAIL = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style><!-- p.MsoNormal {margin:0cm;} --></style></head><body lang=DE-AT link="#0563C1"><div class=WordSection1><p class=MsoNormal>Guten Tag,<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoNormal>die Pläne liegen <a href="https://example.org/plan">hier</a>.<br>Bitte bis Montag.<o:p></o:p></p><p class=MsoNormal><img width=120 height=40 src="cid:image001.png@01D0" alt="Logo"><o:p></o:p></p></div></body></html>`

export const ARTICLE = `<meta charset='utf-8'><article><header><h1 style="font-family:Georgia">Holzbau heute</h1><button>Teilen</button><svg viewBox="0 0 1 1"><path d="M0 0"/></svg></header><figure><img src="https://news.example/bild.jpg" alt="Halle"><figcaption>Die Halle</figcaption></figure><p style="color:rgb(0,0,0)">Holz <strong>trägt</strong> und <em>dämmt</em>, <a href="https://news.example/a?b=1">sagt eine Studie</a>.</p><blockquote><p>Leicht und warm.</p></blockquote><ol start="3"><li>Fichte</li><li>Lärche</li></ol><pre><code class="language-js">const a = 1
const b = 2</code></pre><hr><img src="https://news.example/pixel.gif" width="1" height="1"></article>`

export const NOTES_PAGE = `<meta charset='utf-8'><h3>Übergabe</h3>
<aside>
💡 Schlüssel liegt im Büro.
</aside>
<ul>
<li>[ ] Statik prüfen</li>
<li>[x] Gerüst bestellen</li>
</ul>
<ul>
<li>Keller<ul>
<li>Pumpe</li>
</ul>
</li>
</ul>
<details><summary>Fragen</summary><p>Wer hat den Schlüssel?</p></details>
<table>
<thead>
<tr>
<th>Raum</th>
<th>Stand</th>
</tr>
</thead>
<tbody>
<tr>
<td>Aula</td>
<td>fertig<br>am 3.</td>
</tr>
</tbody>
</table>
<pre><code class="language-javascript">const a = 1;
</code></pre>
<p>Links steht das eine.</p>
<p>Rechts das andere.</p>
<img src="https://prod-files.example/secure/bild.png" alt="bild.png">
<!-- notionvc: 1 -->`

export const NOTES_TEXT = `### Übergabe

<aside>
💡 Schlüssel liegt im Büro.

</aside>

- [ ]  Statik prüfen
- [x]  Gerüst bestellen

<details>
<summary>Fragen</summary>

Wer hat den Schlüssel?

</details>`
