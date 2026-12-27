/**
 * @vitest-environment node
 */
import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { readPageSource } from '../../pages/lib/page-source'
import { blocksOfExport, writeBlocks } from './export-blocks'
import type { PageTarget } from './page-target'

const PAGE = '/app/projects/p/files?doc=11111111-1111-4111-8111-111111111111'
const FILE = '/app/projects/p/files?doc=22222222-2222-4222-8222-222222222222'

const TARGETS: Readonly<Record<string, PageTarget>> = {
  'Unterseite%20(alt.md': { kind: 'page', href: PAGE, title: 'Unterseite (alt' },
  'Unterseite%20%28alt.md': { kind: 'page', href: PAGE, title: 'Unterseite (alt' },
  'Seite.md': { kind: 'page', href: PAGE, title: 'Seite' },
  'Plan.pdf': { kind: 'file', href: FILE, name: 'Plan.pdf' },
  'Untitled.png': { kind: 'picture', src: '/api/documents/p/file', href: FILE, name: 'Untitled.png' },
}

const targetOf = (destination: string): PageTarget =>
  TARGETS[destination] ?? (/^https?:/.test(destination) ? { kind: 'web', url: destination } : { kind: 'words', name: '' })

const importedText = (source: string): string => writeBlocks(blocksOfExport(source, targetOf, (destination) => destination in TARGETS))

const contentOf = (markdown: string): JSONContent[] => readPageSource(markdown).blocks.map(({ content }) => content)

const typesIn = (nodes: readonly JSONContent[]): string[] => nodes.flatMap((node) => [node.type ?? '', ...typesIn(node.content ?? [])])

function wordsIn(nodes: readonly JSONContent[]): string {
  return nodes.map((node) => node.text ?? wordsIn(node.content ?? [])).join('|')
}

describe('blocksOfExport', () => {
  it('writes no space before the words of a to-do or a toggle', () => {
    expect(importedText('- [x]  Schlüssel abholen\n- [ ]  Plan **senden** \n')).toBe('- [x] Schlüssel abholen\n- [ ] Plan **senden**\n')
    expect(importedText('<details>\n<summary>Ablage</summary>\n\nOrdner\n\n</details>')).toBe(':::details[Ablage]\nOrdner\n:::\n')
  })

  it.each([
    ['💡 Zuerst lesen', 'tip', '💡', 'Zuerst lesen'],
    ['⚠️\n\nAchtung', 'warning', '⚠️', 'Achtung'],
    ['❗ Frist', 'important', '❗', 'Frist'],
    ['📐 Maße prüfen', 'note', '📐', 'Maße prüfen'],
    ['<img src="https://www.notion.so/icons/warning_red.svg" alt="warning" width="40px" />\n\nNicht betreten', 'warning', null, 'Nicht betreten'],
  ])('makes a callout of %j', (body, tone, icon, words) => {
    const [callout, ...rest] = contentOf(importedText(`<aside>\n${body}\n\n</aside>`))
    expect(rest).toEqual([])
    expect(callout).toMatchObject({ type: 'callout', attrs: { tone, icon }, content: [{ type: 'paragraph', content: [{ text: words }] }] })
  })

  it('keeps a callout in a toggle in a callout nested', () => {
    const markdown = importedText('<aside>\n💡 Außen\n\n<details>\n<summary>**Mehr** dazu</summary>\n\nInnen\n\n<aside>\n⚠️ Ganz innen\n\n</aside>\n\n</details>\n\n</aside>\n\nDanach')
    expect(contentOf(markdown)).toMatchObject([
      {
        type: 'callout',
        content: [
          { type: 'paragraph' },
          {
            type: 'toggle',
            content: [{ type: 'toggleSummary', content: [{ text: 'Mehr' }, { text: ' dazu' }] }, { type: 'paragraph' }, { type: 'callout', attrs: { tone: 'warning' } }],
          },
        ],
      },
      { type: 'paragraph', content: [{ text: 'Danach' }] },
    ])
  })

  it('reads a list whose items lead their own paragraphs as toggles, and any other list as a list', () => {
    expect(contentOf(importedText('- **Warum?**\n\n    Darum.\n\n- Wie?\n\n    So.\n'))).toMatchObject([
      { type: 'toggle', content: [{ type: 'toggleSummary', content: [{ text: 'Warum?' }] }, { content: [{ text: 'Darum.' }] }] },
      { type: 'toggle', content: [{ type: 'toggleSummary', content: [{ text: 'Wie?' }] }, { content: [{ text: 'So.' }] }] },
    ])
    expect(typesIn(contentOf(importedText('- Fenster\n\n    Holz-Alu\n\n- Türen\n')))).not.toContain('toggle')
    expect(typesIn(contentOf(importedText('- Fassade\n\n    ![Untitled](Untitled.png)\n')))).not.toContain('toggle')
    expect(typesIn(contentOf(importedText('- A\n    - B\n- C\n    - D\n')))).not.toContain('toggle')
  })

  it('parts to-dos from bullets that stand beside them', () => {
    const blocks = contentOf(importedText('- [ ] Statiker anrufen\n- [x] Plan senden\n- Notiz\n- [ ] Letztes\n'))
    expect(blocks.map(({ type }) => type)).toEqual(['taskList', 'bulletList', 'taskList'])
    expect(blocks[0]?.content?.map(({ attrs }) => attrs?.checked)).toEqual([false, true])
  })

  it('makes cards of a page and a file on their own line, and links of them in a sentence', () => {
    expect(contentOf(importedText('[Unterseite (alt](Unterseite%20(alt.md)\n\n[Plan.pdf](Plan.pdf)\n\nSiehe [die Seite](Seite.md).'))).toMatchObject([
      { type: 'pageCard', attrs: { href: PAGE, label: 'Unterseite (alt' } },
      { type: 'fileCard', attrs: { href: FILE, label: 'Plan.pdf' } },
      { type: 'paragraph', content: [{ text: 'Siehe ' }, { type: 'documentLink', attrs: { href: PAGE, label: 'die Seite' } }, { text: '.' }] },
    ])
  })

  it('shows a picture where it stood, with a caption only if somebody wrote one', () => {
    const image = (alt: string) => ({ type: 'image', attrs: { src: '/api/documents/p/file', alt } })
    expect(contentOf(importedText('![Untitled](Untitled.png)'))).toMatchObject([image('')])
    expect(contentOf(importedText('Vorher ![Ansicht Nord](Untitled.png) nachher'))).toMatchObject([{ type: 'paragraph' }, image('Ansicht Nord'), { type: 'paragraph' }])
  })

  it('keeps bookmarks as links and drops an address that is none', () => {
    const markdown = importedText('[https://example.org/a](https://example.org/a)\n\n[Klick](javascript:alert(1))\n\n[Oben](#abschnitt)')
    expect(contentOf(markdown)).toMatchObject([
      { content: [{ text: 'https://example.org/a', marks: [{ type: 'link', attrs: { href: 'https://example.org/a' } }] }] },
      { content: [{ text: 'Klick' }] },
      { content: [{ text: 'Oben' }] },
    ])
    expect(markdown).not.toContain('javascript')
  })

  it('leaves no tag visible: known ones are read, typed ones stay the words they are', () => {
    const markdown = importedText('<u>Unter</u>strichen, <span style="color:red">rot</span> und <iframe src="x"> getippt\n\n<iframe>\n\n<div>\nim Kasten\n</div>\n\nZeile<br>Umbruch\n\n<!-- weg -->')
    const blocks = contentOf(markdown)
    expect(typesIn(blocks)).not.toContain('source')
    expect(typesIn(blocks)).not.toContain('rawInline')
    expect(wordsIn(blocks)).toBe('Unterstrichen, rot und <iframe src="x"> getippt|<iframe>|im Kasten|Zeile||Umbruch')
  })

  it('reads code as code, also when it is HTML', () => {
    const blocks = contentOf(importedText('```html\n<aside>\n</aside>\n```\n\nIm Text `<aside>` und `[x](Seite.md)`.'))
    expect(blocks[0]).toMatchObject({ type: 'codeBlock', content: [{ text: '<aside>\n</aside>' }] })
    expect(blocks[1]).toMatchObject({ content: [{ text: 'Im Text ' }, { text: '<aside>' }, { text: ' und ' }, { text: '[x](Seite.md)' }, { text: '.' }] })
  })

  it('reads equations as equations and prices as prices', () => {
    const blocks = contentOf(importedText('Fläche $a^2$ für $5 bis $10\n\n$$\nE = mc^2\n$$'))
    expect(blocks[0]?.content?.map(({ type, text, attrs }) => text ?? `${type}:${attrs?.value}`)).toEqual(['Fläche ', 'inlineMath:a^2', ' für $5 bis $10'])
    expect(importedText('$$\nE = mc^2\n$$')).toBe('$$\nE = mc^2\n$$\n')
  })

  it('keeps the lines of a cell in the cell', () => {
    expect(importedText('| Raum | Notiz |\n| --- | --- |\n| Aula<br>Nord | hell<br/> |')).toContain('| Aula<br>Nord | hell |')
  })

  it('keeps every line break somebody made', () => {
    expect(contentOf(importedText('Bauherr\nAdresse')).at(0)?.content?.map(({ type }) => type)).toEqual(['text', 'hardBreak', 'text'])
  })

  it('takes text that looks like a block of ours for the text it is', () => {
    expect(wordsIn(contentOf(importedText(':::callout{tone="tip"}\n\nHinweis:Text und [1]: Quelle\n\n[1]: https://example.org')))).toContain(':::callout{tone="tip"}|Hinweis:Text und [1]: Quelle|[1]: |https://example.org')
  })

  it('reads tables, with pictures and pages in a cell as links', () => {
    const [table] = contentOf(importedText('| Raum | Seite |\n| --- | --- |\n| Küche | [S](Seite.md) |\n| Bad | ![Untitled](Untitled.png) |\n'))
    expect(typesIn(table ? [table] : []).filter((type) => type === 'documentLink')).toHaveLength(2)
    expect(typesIn(table ? [table] : [])).not.toContain('rawInline')
  })
})
