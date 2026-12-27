import { afterEach, describe, expect, it } from 'vitest'
import { selectBlocks, turnRun } from './block-moves'
import { selectedRun } from './block-selection'
import { closeEditedPages, editPage } from './page-editing.fixtures'
import type { TurnInto } from './turn-into'

afterEach(closeEditedPages)

const TABLE = '| A | B |\n| - | - |\n| c | d |'
const INSIDE = `${TABLE}\n\n::file[Plan]\n\n![Foto](/api/documents/x/file)\n\n- [x] erledigt\n\n\`\`\`ts\nlet a\n\`\`\``
const CALLOUT = `:::callout{tone="tip"}\nKasten\n\n${INSIDE}\n:::`
const TOGGLE = `:::details[Klappe]\nInnen\n\n${INSIDE}\n:::`

function turned(markdown: string, text: string, target: TurnInto): string {
  const page = editPage(markdown)
  if (markdown.startsWith(':::callout')) selectBlocks(page.editor, { from: 0, to: page.editor.state.doc.firstChild?.nodeSize ?? 0 })
  else page.caretAt(text)
  const run = selectedRun(page.editor.state)
  if (run) turnRun(page.editor, run, target)
  return page.written()
}

describe('turning a block that holds others', () => {
  it('makes code of its words and leaves everything else below it', () => {
    expect(turned(CALLOUT, 'Kasten', 'code')).toBe(`\`\`\`\nKasten\n\`\`\`\n\n${INSIDE}`)
    expect(turned(TOGGLE, 'Klappe', 'code')).toBe(`\`\`\`\nKlappe\nInnen\n\`\`\`\n\n${INSIDE}`)
    expect(turned(`- Punkt\n\n  ${TABLE.replaceAll('\n', '\n  ')}\n\n  ::file[Plan]`, 'Punkt', 'code')).toBe(`\`\`\`\nPunkt\n\`\`\`\n\n${TABLE}\n\n::file[Plan]`)
  })

  it.each([
    ['paragraph', `Klappe\n\nInnen\n\n${INSIDE}`],
    ['heading2', `## Klappe\n\nInnen\n\n${INSIDE}`],
    ['callout', `:::callout{tone="note"}\nKlappe\n\nInnen\n\n${INSIDE}\n:::`],
  ] as const)('leaves what is inside a toggle as it is, as %s', (target, markdown) => {
    expect(turned(TOGGLE, 'Klappe', target)).toBe(markdown)
  })

  it('keeps it inside the entry when it becomes a list', () => {
    expect(turned(':::details[Klappe]\n- [x] erledigt\n\n---\n:::', 'Klappe', 'bulletList')).toBe('- Klappe\n\n  - [x] erledigt\n\n  ---')
    expect(turned(':::callout{tone="tip"}\nKasten\n\n```mermaid\ngraph TD\n```\n:::', 'Kasten', 'taskList')).toBe('- [ ] Kasten\n  ```mermaid\n  graph TD\n  ```')
  })

  it('takes the line of an entry and leaves the entries under it a list', () => {
    expect(turned('- Punkt\n  - [x] darunter\n- Rest', 'Punkt', 'heading1')).toBe('# Punkt\n\n- [x] darunter\n\n* Rest')
  })

  it('has nothing to fold away in a toggle nobody has written in', () => {
    expect(turned(':::details[Klappe]\n:::', 'Klappe', 'paragraph')).toBe('Klappe')
  })

  it('writes in code what a person reads', () => {
    expect(turned('Frag :person[Anna]{user="u1"}:cite[Statik]{url="https://example.at"}', 'Frag', 'code')).toBe('```\nFrag @Anna [Statik]\n```')
  })
})

describe('turning a block into what it is', () => {
  it.each([
    ['callout', ':::callout{tone="warning" icon="📌"}\nFrist\n:::', 'Frist'],
    ['code', '```ts title="a"\nlet a\n```', 'let a'],
    ['taskList', '- [x] fertig\n- [ ] offen', 'fertig'],
    ['orderedList', '3. drei\n4. vier', 'vier'],
    ['toggle', ':::details[Dach]{level="2"}\n- [x] innen\n:::', 'Dach'],
    ['heading2', '## Titel', 'Titel'],
    ['quote', '> **Zitat**\n>\n> - [x] mehr', 'Zitat'],
  ] as const)('changes nothing about a %s', (target, markdown, text) => {
    expect(turned(markdown, text, target)).toBe(markdown)
  })

  it('leaves those of several alone that are it already', () => {
    const page = editPage('eins\n\n:::callout{tone="warning"}\nzwei\n:::')
    selectBlocks(page.editor, { from: 0, to: page.editor.state.doc.content.size })
    turnRun(page.editor, { from: 0, to: page.editor.state.doc.content.size }, 'callout')
    expect(page.written()).toBe(':::callout{tone="note"}\neins\n:::\n\n:::callout{tone="warning"}\nzwei\n:::')
  })
})
