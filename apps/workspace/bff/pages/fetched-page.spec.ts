import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { readPageSource } from '@/features/documents/pages/lib/page-source'
import { FETCHED_EVERY_BLOCK, FETCHED_PAGE, FETCHED_WORKING_PAGE } from './fetched-page.fixtures'
import { iconOfFetched, takeOverChange, takeOverPage } from './fetched-page'
import { peopleNamedIn } from './named-people'

const blocksOf = (markdown: string): JSONContent[] => readPageSource(markdown).blocks.map(({ content }) => content)
const typesIn = (content: JSONContent): string[] => [content.type ?? '', ...(content.content ?? []).flatMap(typesIn)]
const wordsIn = (content: JSONContent): string => content.text ?? (content.content ?? []).map(wordsIn).join(content.type === 'paragraph' ? '' : ' ')
const awaitedIn = ({ type, attrs, content = [] }: JSONContent): string[] => (type === 'fileCard' && attrs?.href === '' ? [String(attrs.label)] : content.flatMap(awaitedIn))
const over = (markdown: string): string => takeOverPage(markdown).content

const texts = (block: JSONContent): JSONContent[] => (block.type === 'text' ? [block] : (block.content ?? []).flatMap(texts))
const markedAs = (markdown: string, mark: string): string[] =>
  blocksOf(markdown).flatMap(texts).filter(({ marks = [] }) => marks.some(({ type }) => type === mark)).map(({ text = '' }) => text)

describe('a page fetched from another tool', () => {
  const { content, leftOut } = takeOverPage(FETCHED_PAGE, 'Jour fixe')

  it('opens in the editor as real blocks, with no tag left in it', () => {
    const blocks = blocksOf(content)
    const types = blocks.flatMap(typesIn)
    expect(types).toEqual(expect.arrayContaining(['callout', 'toggle', 'columns', 'column', 'table', 'taskList', 'orderedList', 'blockquote', 'contents', 'codeBlock', 'heading']))
    expect(blocks.filter((block) => typesIn(block).includes('source'))).toEqual([expect.objectContaining({ type: 'source', attrs: { value: '$$\na < b\n$$' } })])
    const prose = blocks.filter(({ type }) => type !== 'codeBlock' && type !== 'source').map(wordsIn).join('\n')
    expect(prose.replace('<b>kein Tag</b>', '').replace('<u> bleibt', '')).not.toMatch(/<\/?[a-z]/)
  })

  it('keeps the row’s properties on top, but not its title, address or bare references', () => {
    expect(content.split('\n\n')[0]).toBe(
      [
        '**Aufgaben:** [1](https://app.example.com/p/a), [2](https://app.example.com/p/b)',
        '**Typ:** Intern',
        '**Fertig:** ☑',
        '**Erstellt:** 2026-10-29 22:17 UTC',
        '**Datum:** 2026-12-15 15:31 UTC – 2026-12-15 16:48 UTC',
      ].join('\\\n')
    )
  })

  it('names what could not come along', () => {
    expect(leftOut.map(({ kind, name }) => `${kind} ${name}`)).toEqual([
      'icon x', 'property Teilnehmer', 'property Formel', 'style yellow', 'icon warning', 'page Aufgaben', 'style red', 'style purple', 'file Schnitt', 'file Plan', 'style gray',
    ])
    expect(leftOut.find(({ name }) => name === 'Schnitt')?.source).toBe('notion-file-block://a/b?space_id=1&name=Schnitt%20A.png')
  })

  it('takes nothing of what stands around the page', () => {
    expect(content).not.toMatch(/Here is the result|ancestor-path|CREATE TABLE/)
  })

  it('keeps the names of its people as words, so nobody is told of it', () => {
    expect(content).toContain('Anna Muster')
    expect(peopleNamedIn(content)).toEqual([])
  })

  it('makes a source of each citation, named after its site, and keeps an address without https a link', () => {
    expect(over('Quelle [^https://www.example.com/x?a=1&b=2]. Gut:[^https://example.org/y]<br/>Alt [^http://example.net/z].')).toBe(
      'Quelle :cite[example.com]{url="https://www.example.com/x?a=1&amp;b=2"}. Gut: :cite[example.org]{url="https://example.org/y"}\\\nAlt [example.net](http://example.net/z).'
    )
    expect(blocksOf(over('Quelle [^https://example.com/x].')).flatMap(typesIn)).toContain('citation')
  })

  it('stays as it is when it is taken over again', () => {
    expect(takeOverPage(content)).toEqual({ content, leftOut: [] })
  })

  it('may be blank but for its properties', () => {
    const blank = '<page url="https://app.example.com/p/1">\n<properties>\n{"Wunsch":"Lift","title":"x"}\n</properties>\n<blank-page>This page is blank and has no content.</blank-page>\n</page>'
    expect(over(blank)).toBe('**Wunsch:** Lift')
  })
})

describe('a page in use, as it is really answered', () => {
  const { content, leftOut } = takeOverPage(FETCHED_WORKING_PAGE, 'Ablage')

  it('keeps every piece of code word for word, wherever it stands', () => {
    expect(markedAs(content, 'code')).toEqual([
      'JJJJMMTT_Typ', 'ABLAGE.md', '_', '01_Plan & Text', 'JJJJMMTT_Typ', '20261014_Bericht.pdf', '-', '## Titel', '[Name](Ziel)', '`x`', '<page>', '<b>fett</code>', 'a|b',
    ])
  })

  it('joins a mark that was cut into pieces', () => {
    expect(markedAs(content, 'bold')).toEqual(['Kurz:', 'Stand:', 'Diese Liste', 'Benennung:', '-', ':', 'Achtung ', '## Titel'])
    expect(markedAs(content, 'italic')).toEqual(['Von [Start] bis [Ende], ~4 Wochen.'])
  })

  it('leaves no block the editor cannot open', () => {
    expect(blocksOf(content).flatMap(typesIn)).toEqual(expect.arrayContaining(['callout', 'heading', 'bulletList', 'blockquote', 'table', 'toggle', 'orderedList']))
    expect(blocksOf(content).flatMap(typesIn)).not.toEqual(expect.arrayContaining(['source']))
    expect(blocksOf(content).flatMap(typesIn)).not.toEqual(expect.arrayContaining(['rawInline']))
  })

  it('keeps the icons of the page and of its callout, and names the rest', () => {
    expect(iconOfFetched(FETCHED_WORKING_PAGE)).toBe('🧭')
    expect(content).toContain(':::callout{tone="note" icon="📌"}')
    expect(leftOut).toEqual([
      { kind: 'style', name: 'gray' },
      { kind: 'page', name: '', source: 'https://app.example.com/p/7' },
      { kind: 'database', name: '', source: 'collection://5d-6e' },
      { kind: 'style', name: 'purple' },
      { kind: 'database', name: 'Quellen', source: 'https://app.example.com/p/5' },
    ])
  })
})

describe('one of every block, as it is really answered', () => {
  const { content, leftOut } = takeOverPage(FETCHED_EVERY_BLOCK, 'Jeder Block')

  it('opens as blocks to write in, down to those inside columns and toggles', () => {
    const blocks = blocksOf(content)
    const inside = (type: string): string[] => blocks.filter((block) => block.type === type).flatMap(typesIn)
    expect(blocks.filter((block) => typesIn(block).includes('source')).map(({ attrs }) => attrs?.value)).toEqual([expect.stringMatching(/^\$\$\nU = /)])
    expect(inside('columns')).toEqual(expect.arrayContaining(['heading', 'bulletList', 'taskList', 'callout']))
    expect(inside('toggle')).toEqual(expect.arrayContaining(['orderedList', 'taskList']))
    expect(blocks.map(({ type }) => type)).toEqual(expect.arrayContaining(['contents', 'table', 'blockquote', 'horizontalRule', 'codeBlock']))
  })

  it('keeps its marks wherever they stand, and the words of its listing', () => {
    expect(markedAs(content, 'code')).toEqual(['code mit | Strich', 'code', 'pfad/datei.md', '6,1', 'A-A'])
    expect(markedAs(content, 'bold')).toEqual(['fett', 'fett mit ', 'code', ' darin', 'fett', 'fett'])
    expect(content).toContain('```ts\nconst u = `Wert ${1 / r}`\n// <b>kein Tag</b>\n```')
  })

  it('keeps the level of a heading that folds away, and the sign of a tab', () => {
    const toggles = blocksOf(content).filter(({ type }) => type === 'toggle')
    expect(toggles.map(({ attrs, content: [head] = [] }) => [attrs?.level, head?.content?.[0]?.text])).toEqual([
      [2, 'Aufklappbare Überschrift'],
      [null, 'Einfacher Aufklapper mit '],
      [null, '🏠 Erster Reiter'],
      [null, 'Zweiter Reiter'],
    ])
  })

  it('leaves the place of a file where the file stood, and its words where a cell has no room for one', () => {
    expect(blocksOf(content).flatMap(awaitedIn)).toEqual(['Skizze der Wohnung', 'Stückliste'])
    expect(takeOverPage('<table>\n<tr>\n<td>Schnitt</td>\n<td>![A-A](notion-file-block://a/b)</td>\n</tr>\n</table>').content).toContain('| Schnitt | A-A |')
    expect(takeOverPage('![](notion-file-block://a/b?name=Schnitt%20A.png)').content).toBe('::file[Schnitt A.png]')
    expect(takeOverPage('![Ansicht](https://example.com/a.png)').content).toBe('![Ansicht](https://example.com/a.png)')
  })

  it('names every style and file it lets go', () => {
    expect(leftOut.map(({ kind, name }) => `${kind} ${name}`)).toEqual([
      'style underline', 'style red', 'style yellow', 'file Skizze der Wohnung', 'style green', 'style purple', 'file Stückliste', 'page Unterseite Technik',
    ])
  })
})

describe('however much of the answer is sent', () => {
  const text = '<page url="https://app.example.com/p/1" icon="🧭">\n<ancestor-path></ancestor-path>\n<properties>\n{"title":"T","Typ":"Intern"}\n</properties>\n<content>\nGilt <code>ab</code>\n</content>\n</page>'

  it.each([
    ['the text of it', text, '**Typ:** Intern\n\nGilt `ab`', '🧭'],
    ['the whole answer', JSON.stringify({ metadata: { type: 'page' }, title: 'T', text }), '**Typ:** Intern\n\nGilt `ab`', '🧭'],
    ['without the properties', text.replace(/<properties>[\s\S]*<\/properties>\n/, ''), 'Gilt `ab`', '🧭'],
    ['with properties cut short', text.replace('"Typ":"Intern"}', '"Typ":'), 'Gilt `ab`', '🧭'],
    ['only the content', '<content>\nGilt <code>ab</code>\n</content>', 'Gilt `ab`', null],
    ['only what the content holds', 'Gilt <code>ab</code>', 'Gilt `ab`', null],
    ['with its end missing', text.replace('\n</content>\n</page>', ''), '**Typ:** Intern\n\nGilt `ab`', '🧭'],
  ])('%s', (_, sent, content, icon) => {
    expect(over(sent)).toBe(content)
    expect(iconOfFetched(sent)).toBe(icon)
  })

  it('shows its html listing as a listing, also when nothing else in it is a tag', () => {
    const listing = (language: string) => `Text\n\n\`\`\`${language}\n<b>x</b>\n\`\`\``
    expect(over(`<content>\n${listing('html')}\n</content>`)).toBe(listing('markup'))
    expect(over(`<content>\nEin <code>x</code>\n\n${listing('html')}\n</content>`)).toBe(`Ein \`x\`\n\n${listing('markup')}`)
  })

  it('names an icon that is no emoji', () => {
    expect(takeOverPage(text.replace('🧭', 'icons/pizza_blue')).leftOut).toEqual([{ kind: 'icon', name: 'pizza' }])
  })
})

describe('text that only looks like it', () => {
  it.each([
    ['our own blocks', ':::callout{tone="tip"}\nJa\n:::\n\n| a |\n| - |\n| b |\n'],
    ['code', 'Schreib `<b>` und\n\n```html\n<callout icon="x">\n```\n'],
    ['escaped tags', 'Ein \\<b>Tag\\</b>'],
    ['tags nobody knows', '<marquee>ja</marquee>'],
    ['a tag never closed', 'a <b>offen und a < b'],
    ['code never closed', 'Das <code>-Tag'],
    ['escaped code', 'Ein \\<code>x\\</code>'],
    ['pictures of ours and of the web', '![Plan](/api/documents/1/file) ![x](https://example.com/x.png)'],
    ['a formula', '$$\n<b>\n$$'],
  ])('leaves %s alone', (_, markdown) => {
    expect(takeOverPage(markdown)).toEqual({ content: markdown, leftOut: [] })
  })
})

describe('marks around words', () => {
  it.each([
    ['<b>Frist:</b>bald', '**Frist**:bald'],
    ['<b>Frist: </b>bald', '**Frist:** bald'],
    ['<b><i>sehr</i></b> gut', '***sehr*** gut'],
    ['a<b>(b)</b>c', 'a(b)c'],
    ['<span color="red"><u>rot</u></span>', 'rot'],
    ['<b></b>leer', 'leer'],
    ['<b>A</b><b>B</b>', '**AB**'],
    ['\\`a <b>b</b> \\`', '\\`a **b** \\`'],
    ['Ein ` und <b>fett</b>\n\nnoch ein `', 'Ein ` und **fett**\n\nnoch ein `'],
  ])('writes %s as %s', (markdown, expected) => {
    expect(over(markdown)).toBe(expected)
  })
})

describe('one element', () => {
  it.each([
    ['a callout whose icon says no tone keeps the icon', '<callout icon="⚡">\nText\n</callout>', ':::callout{tone="note" icon="⚡"}\nText\n:::'],
    ['a callout whose colour says the tone', '<callout icon="🧱" color="red_bg">\nText\n</callout>', ':::callout{tone="important" icon="🧱"}\nText\n:::'],
    ['a callout with no icon', '<callout color="green_bg">\nText\n</callout>', ':::callout{tone="tip"}\nText\n:::'],
    ['a callout with a drawn icon', '<callout icon="icons/warning_red">\nText\n</callout>', ':::callout{tone="warning"}\nText\n:::'],
    ['a toggle with nothing in it', '<toggle>\nMehr\n</toggle>', ':::details[Mehr]\n:::'],
    ['a toggle with no label', '<toggle>\n<p />\n\n- a\n</toggle>', ':::details[]\n- a\n:::'],
    ['tabs', '<tabs>\n<tab icon="x">\nEins\n\na\n</tab>\n<tab>\nZwei\n\nb\n</tab>\n</tabs>', ':::details[Eins]\na\n:::\n\n:::details[Zwei]\nb\n:::'],
    ['five columns, more than a page has', `<columns>${'<column>\nx\n</column>'.repeat(5)}</columns>`, 'x\n\nx\n\nx\n\nx\n\nx'],
    ['a table without a header row', '<table header-row="false">\n<tr>\n<td>a</td>\n<td>b</td>\n</tr>\n</table>', '|  |  |\n| --- | --- |\n| a | b |'],
    ['a break in a pipe table', '| a<br />b |\n| --- |', '| a<br>b |\n| --- |'],
    ['a break in a table of tags', '<table><tr><td>a<br />b</td></tr></table>', '| a<br>b |\n| --- |'],
    ['a mentioned page', 'Siehe <mention url="https://app.example.com/p/1">Dach (neu)</mention>', 'Siehe [Dach (neu)](https://app.example.com/p/1)'],
    ['a span of time', '<date start="2026-12-17" end="2026-12-18" start-time="09:00" />', '2026-12-17 09:00 – 2026-12-18'],
    ['a synced block', '<synced-block url="https://x.example/1">\nText\n</synced-block>', 'Text'],
    ['a film on the web', '<video source="https://example.com/a(1).mp4">Rundgang</video>', '[Rundgang](https://example.com/a%281%29.mp4)'],
    ['a block within a list item', '- <callout icon="💡">\n  Text\n  </callout>\n- b', '- :::callout{tone="tip" icon="💡"}\n  Text\n  :::\n\n- b'],
  ])('%s', (_, markdown, expected) => {
    expect(over(markdown)).toBe(expected)
    expect(blocksOf(expected).flatMap(typesIn)).not.toContain('source')
  })

  it('puts a meeting’s summary before its notes and says the transcript stayed behind', () => {
    const meeting =
      '<meeting-notes view-url="x">\nBesprechung\n<meeting-notes-section-notes>\nNotiz\n</meeting-notes-section-notes>\n' +
      '<meeting-notes-section-summary>\nKurz\n</meeting-notes-section-summary>\n<meeting-notes-section-transcript>\nTranscript omitted\n</meeting-notes-section-transcript>\n</meeting-notes>'
    expect(takeOverPage(meeting)).toEqual({ content: '### Besprechung\n\nKurz\n\nNotiz', leftOut: [{ kind: 'transcript', name: 'Besprechung' }] })
  })
})

describe('a change written the same way', () => {
  it('turns new text into our blocks and leaves the text it looks for alone', () => {
    const { content, leftOut } = takeOverChange({
      edits: [{ oldText: '<b>alt</b>', newText: '<b>neu</b>' }],
      insert: [{ markdown: '<callout icon="💡">\nTipp\n</callout>\n\n![Plan](notion-file-block://a/b?name=p.pdf)', position: 'end' }],
    })
    expect(content).toEqual({
      edits: [{ oldText: '<b>alt</b>', newText: '**neu**' }],
      insert: [{ markdown: ':::callout{tone="tip" icon="💡"}\nTipp\n:::\n\n::file[Plan]', position: 'end' }],
    })
    expect(leftOut).toEqual([{ kind: 'file', name: 'Plan', source: 'notion-file-block://a/b?name=p.pdf' }])
  })
})

describe('the icon of a taken-over page', () => {
  it('comes along when it is an emoji', () => {
    expect(iconOfFetched(FETCHED_PAGE.replace('icon="x"', 'icon="🏗️"'))).toBe('🏗️')
    expect(iconOfFetched(FETCHED_PAGE.replace('icon="x"', 'icon="https://example.com/i.png"'))).toBeNull()
    expect(iconOfFetched('<page url="u" icon="🏗️">')).toBeNull()
  })
})
