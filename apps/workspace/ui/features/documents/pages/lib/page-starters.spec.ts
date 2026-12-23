import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { pages as inGerman } from '@/i18n/dictionaries/de/pages'
import { pages as inEnglish } from '@/i18n/dictionaries/en/pages'
import { pageExtensions } from './page-extensions'
import { PAGE_STARTERS, startersFor, startWith } from './page-starters'

let editor: Editor | undefined
afterEach(() => editor?.destroy())

function open(): Editor {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: pageExtensions({ placeholder: () => '', taskLabel: (text) => text, openBlockMenu: () => false }),
  })
  return editor
}
const type = ({ view, state }: Editor, text: string): void => view.dispatch(state.tr.insertText(text))

describe('startWith', () => {
  it('waits for the first answer behind its label', () => {
    const page = open()
    startWith(page, '**Ort:**\n\n## Themen\n\n- \n', null)
    type(page, 'Baustelle')
    expect(page.state.doc.firstChild?.textContent).toBe('Ort: Baustelle')
  })

  it('waits in the first empty line where nothing carries a label', () => {
    const page = open()
    startWith(page, '## Themen\n\n- \n', null)
    type(page, 'Fassade')
    expect(page.state.doc.children.map((block) => block.textContent)).toEqual(['Themen', 'Fassade'])
  })

  it('is taken back by one undo', () => {
    const page = open()
    startWith(page, '## Themen\n\n- \n', null)
    page.commands.undo()
    expect(page.isEmpty).toBe(true)
  })

  it.each([inGerman, inEnglish].flatMap(({ starters }) => PAGE_STARTERS.map((starter) => [starters[starter].name, starters[starter].text] as const)))(
    'writes %s with elements a page knows',
    (_name, text) => {
      const page = open()
      startWith(page, text, 'p-1')
      const kinds = new Set<string>()
      page.state.doc.descendants((node) => void kinds.add(node.type.name))
      expect(kinds.has('openPoints')).toBe(text.includes('::open-points'))
      expect([...kinds]).not.toContain('source')
      expect(page.state.doc.textContent).not.toMatch(/\[[ x]?\]|\*\*|##/)
      expect(page.state.doc.childCount).toBeGreaterThan(4)
    },
  )
})

describe('startersFor', () => {
  it('offers the project at a glance only inside a project', () => {
    expect(startersFor({ projectId: null })).not.toContain('overview')
    expect(startersFor({ projectId: 'p-1' })).toContain('overview')
  })
})
