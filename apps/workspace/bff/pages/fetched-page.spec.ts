import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { readPageSource } from '@/features/documents/pages/lib/page-source'
import { FETCHED_PAGE } from './fetched-page.fixtures'
import { iconOfFetched, takeOverChange, takeOverPage } from './fetched-page'
import { peopleNamedIn } from './named-people'

const blocksOf = (markdown: string): JSONContent[] => readPageSource(markdown).blocks.map(({ content }) => content)
const typesIn = (content: JSONContent): string[] => [content.type ?? '', ...(content.content ?? []).flatMap(typesIn)]
const wordsIn = (content: JSONContent): string => content.text ?? (content.content ?? []).map(wordsIn).join(content.type === 'paragraph' ? '' : ' ')
const over = (markdown: string): string => takeOverPage(markdown).content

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
    expect(leftOut.map(({ kind, name }) => `${kind} ${name}`)).toEqual(['property Teilnehmer', 'property Formel', 'page Aufgaben', 'file Schnitt', 'file Plan'])
    expect(leftOut.find(({ name }) => name === 'Schnitt')?.source).toBe('notion-file-block://a/b?space_id=1&name=Schnitt%20A.png')
  })

  it('takes nothing of what stands around the page', () => {
    expect(content).not.toMatch(/Here is the result|ancestor-path|CREATE TABLE/)
  })

  it('keeps the names of its people as words, so nobody is told of it', () => {
    expect(content).toContain('Anna Muster')
    expect(peopleNamedIn(content)).toEqual([])
  })

  it('stays as it is when it is taken over again', () => {
    expect(takeOverPage(content)).toEqual({ content, leftOut: [] })
  })

  it('may be blank but for its properties', () => {
    const blank = '<page url="https://app.example.com/p/1">\n<properties>\n{"Wunsch":"Lift","title":"x"}\n</properties>\n<blank-page>This page is blank and has no content.</blank-page>\n</page>'
    expect(over(blank)).toBe('**Wunsch:** Lift')
  })
})

describe('text that only looks like it', () => {
  it.each([
    ['our own blocks', ':::callout{tone="tip"}\nJa\n:::\n\n| a |\n| - |\n| b |\n'],
    ['code', 'Schreib `<b>` und\n\n```html\n<callout icon="x">\n```\n'],
    ['escaped tags', 'Ein \\<b>Tag\\</b>'],
    ['tags nobody knows', '<marquee>ja</marquee>'],
    ['a tag never closed', 'a <b>offen und a < b'],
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
  ])('writes %s as %s', (markdown, expected) => {
    expect(over(markdown)).toBe(expected)
  })
})

describe('one element', () => {
  it.each([
    ['a callout whose icon says no tone keeps the icon', '<callout icon="⚡">\nText\n</callout>', ':::callout{tone="note"}\n⚡ Text\n:::'],
    ['a toggle with nothing in it', '<toggle>\nMehr\n</toggle>', ':::details[Mehr]\n:::'],
    ['a toggle with no label', '<toggle>\n<p />\n\n- a\n</toggle>', ':::details[]\n- a\n:::'],
    ['tabs', '<tabs>\n<tab icon="x">\nEins\n\na\n</tab>\n<tab>\nZwei\n\nb\n</tab>\n</tabs>', ':::details[Eins]\na\n:::\n\n:::details[Zwei]\nb\n:::'],
    ['five columns, more than a page has', `<columns>${'<column>\nx\n</column>'.repeat(5)}</columns>`, 'x\n\nx\n\nx\n\nx\n\nx'],
    ['a table without a header row', '<table header-row="false">\n<tr>\n<td>a</td>\n<td>b</td>\n</tr>\n</table>', '|  |  |\n| --- | --- |\n| a | b |'],
    ['a break in a pipe table', '| a<br />b |\n| --- |', '| a b |\n| --- |'],
    ['a mentioned page', 'Siehe <mention url="https://app.example.com/p/1">Dach (neu)</mention>', 'Siehe [Dach (neu)](https://app.example.com/p/1)'],
    ['a span of time', '<date start="2026-12-17" end="2026-12-18" start-time="09:00" />', '2026-12-17 09:00 – 2026-12-18'],
    ['a synced block', '<synced-block url="https://x.example/1">\nText\n</synced-block>', 'Text'],
    ['a film on the web', '<video source="https://example.com/a(1).mp4">Rundgang</video>', '[Rundgang](https://example.com/a%281%29.mp4)'],
    ['a block within a list item', '- <callout icon="💡">\n  Text\n  </callout>\n- b', '- :::callout{tone="tip"}\n  Text\n  :::\n\n- b'],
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
      insert: [{ markdown: ':::callout{tone="tip"}\nTipp\n:::\n\nPlan', position: 'end' }],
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
