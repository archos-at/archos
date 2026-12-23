import { describe, expect, it } from 'vitest'
import { readPageSource } from '@/features/documents/pages/lib/page-source'
import { withInsert } from './page-insert'
import type { PageInsert } from './page-wire'

const inserted = (text: string, insert: PageInsert): string => {
  const outcome = withInsert(text, insert)
  if (!outcome.ok) throw new Error(outcome.reason)
  return outcome.text
}

const PAGE = `# Schule

Zwei Zeilen
in einem Absatz

| Bauteil | U-Wert |
| - | - |
| Dach | 0,15 |

\`\`\`ts
const a = 1

const b = 2
\`\`\`

:::callout{tone="note"}
Hinweis eins

Hinweis zwei
:::

::::columns
:::column
links
:::

:::column
rechts
:::
::::

> Zitat

Ende
`

const rawsOf = (markdown: string): string[] => readPageSource(markdown).blocks.map(({ raw }) => raw)

describe('new blocks', () => {
  it('go to the start and to the end, one blank line apart', () => {
    expect(inserted('\n', { markdown: 'Neu', position: 'end' })).toBe('Neu\n')
    expect(inserted('\n', { markdown: 'Neu', position: 'start' })).toBe('Neu\n')
    expect(inserted('Text\n', { markdown: '\n## Neu\n', position: 'end' })).toBe('Text\n\n## Neu\n')
    expect(inserted('Text', { markdown: 'Neu', position: 'end' })).toBe('Text\n\nNeu\n')
    expect(inserted('\n\nText\n\n\n', { markdown: 'Neu', position: 'start' })).toBe('Neu\n\nText\n\n\n')
  })

  const LINES: readonly [line: string, block: number][] = [
    ['# Schule', 0],
    ['Zwei Zeilen', 1],
    ['in einem Absatz', 1],
    ['| Dach', 2],
    ['const b', 3],
    [':::callout', 4],
    ['::::columns', 5],
    ['> Zitat', 6],
    ['Ende', 7],
  ]

  it.each(LINES)('land beside the whole block the line %j is in, and leave every other block as it was', (line, block) => {
    const before = rawsOf(PAGE)
    expect(rawsOf(inserted(PAGE, { markdown: 'Neu', after: line }))).toEqual(before.toSpliced(block + 1, 0, 'Neu'))
    expect(rawsOf(inserted(PAGE, { markdown: 'Neu', before: line }))).toEqual(before.toSpliced(block, 0, 'Neu'))
  })

  it('land inside a container only beside a line inside it', () => {
    expect(inserted(PAGE, { markdown: 'Neu', after: 'Hinweis eins' })).toContain(':::callout{tone="note"}\nHinweis eins\n\nNeu\n\nHinweis zwei\n:::')
    expect(inserted(PAGE, { markdown: 'Neu', before: 'Hinweis eins' })).toContain(':::callout{tone="note"}\nNeu\n\nHinweis eins')
    expect(inserted(PAGE, { markdown: 'Neu', after: 'Hinweis zwei' })).toContain('Hinweis zwei\n\nNeu\n:::')
    expect(inserted(PAGE, { markdown: 'Neu', after: 'links' })).toContain(':::column\nlinks\n\nNeu\n:::')
  })

  it('bring their own container into another', () => {
    const page = inserted(PAGE, { markdown: ':::details[Mehr]\nInhalt\n:::', after: 'Hinweis eins' })
    const callout = readPageSource(page).blocks[4]?.content
    expect(callout?.content?.map(({ type }) => type)).toEqual(['paragraph', 'toggle', 'paragraph'])
  })
})

describe('the line that says where', () => {
  const HEADINGS = '## Dach\n\n## Dachaufbau\n\n## Wand\n\n## Wand\n'

  it('is found by its first words, and a whole line wins over one that only starts so', () => {
    expect(inserted(HEADINGS, { markdown: 'Neu', after: '## Dachauf' })).toContain('## Dachaufbau\n\nNeu')
    expect(inserted(HEADINGS, { markdown: 'Neu', after: '## Dach' })).toContain('## Dach\n\nNeu')
  })

  it('may be several lines, the last of which counts for below and the first for above', () => {
    expect(inserted('a\n\nb\n\nc\n', { markdown: 'Neu', after: 'a\n\nb' })).toBe('a\n\nb\n\nNeu\n\nc\n')
    expect(inserted('a\n\nb\n\nc\n', { markdown: 'Neu', before: 'b\n\nc' })).toBe('a\n\nNeu\n\nb\n\nc\n')
  })

  it('is refused when it is not there or there more than once', () => {
    expect(withInsert(HEADINGS, { markdown: 'Neu', after: 'Dachaufbau' })).toEqual({ ok: false, reason: 'not_found' })
    expect(withInsert(HEADINGS, { markdown: 'Neu', after: '## Wand' })).toEqual({ ok: false, reason: 'found_more_than_once', count: 2 })
  })
})

describe('list items', () => {
  const TASKS = 'Offen:\n\n- [ ] Vermesser\n  - [ ] Termin\n- [ ] Statiker\n\nDanach\n'

  it('join the list of the item they are sent beside, below what hangs on it', () => {
    expect(inserted(TASKS, { markdown: '- [ ] Geologe', after: '- [ ] Vermesser' })).toBe('Offen:\n\n- [ ] Vermesser\n  - [ ] Termin\n- [ ] Geologe\n- [ ] Statiker\n\nDanach\n')
    expect(inserted(TASKS, { markdown: '- [ ] Geologe', before: '- [ ] Vermesser' })).toContain('Offen:\n\n- [ ] Geologe\n- [ ] Vermesser')
    expect(inserted(TASKS, { markdown: '- [ ] Geologe', after: '- [ ] Statiker' })).toContain('- [ ] Statiker\n- [ ] Geologe\n\nDanach')
  })

  it('take the depth of a nested item', () => {
    expect(inserted(TASKS, { markdown: '- [ ] Ort\n- [ ] Uhrzeit', after: '- [ ] Termin' })).toContain('  - [ ] Termin\n  - [ ] Ort\n  - [ ] Uhrzeit\n- [ ] Statiker')
  })

  it('come up to the depth of the item, with what hangs on them', () => {
    expect(inserted(TASKS, { markdown: '  - [ ] Ort\n    - [ ] Plan', after: '- [ ] Statiker' })).toContain('- [ ] Statiker\n- [ ] Ort\n  - [ ] Plan\n\nDanach')
  })

  it('go on with the list at the end of the page or below its heading', () => {
    expect(inserted('- [ ] a\n', { markdown: '- [ ] b', position: 'end' })).toBe('- [ ] a\n- [ ] b\n')
    expect(inserted('## Offen\n\n- [ ] a\n', { markdown: '- [ ] b', after: '## Offen' })).toBe('## Offen\n\n- [ ] b\n- [ ] a\n')
    expect(inserted('1. a\n2. b\n', { markdown: '3. c', position: 'end' })).toBe('1. a\n2. b\n3. c\n')
  })

  it('take the bullet and the spacing the list has', () => {
    expect(inserted('* a\n\n* b\n', { markdown: '- c', after: '* a' })).toBe('* a\n\n* c\n\n* b\n')
  })

  it('stay a list of their own beside a list of another kind', () => {
    const page = inserted('- [ ] a\n- [ ] b\n', { markdown: '- c', after: '- [ ] a' })
    expect(page).toBe('- [ ] a\n- [ ] b\n\n* c\n')
    expect(readPageSource(page).blocks.map(({ content }) => content.type)).toEqual(['taskList', 'bulletList'])
  })

  it('leave a list whole when something else is sent beside an item', () => {
    expect(inserted(TASKS, { markdown: 'Neu', after: '- [ ] Vermesser' })).toBe('Offen:\n\n- [ ] Vermesser\n  - [ ] Termin\n- [ ] Statiker\n\nNeu\n\nDanach\n')
  })
})

describe('a block that would swallow the page', () => {
  it.each([':::callout\nText', '```ts\nconst a = 1', 'Text\n:::', '$$\nx^2'])('is refused: %j', (markdown) => {
    expect(withInsert(PAGE, { markdown, after: 'Ende' })).toEqual({ ok: false, reason: 'unbalanced' })
  })

  it('at the end of the page lets nothing follow it, and does not stop a change above it', () => {
    const open = 'Text\n\n```ts\nconst a = 1\n'
    expect(withInsert(open, { markdown: 'Neu', position: 'end' })).toEqual({ ok: false, reason: 'page_left_open' })
    expect(inserted(open, { markdown: 'Neu', after: 'Text' })).toBe('Text\n\nNeu\n\n```ts\nconst a = 1\n')
  })
})
