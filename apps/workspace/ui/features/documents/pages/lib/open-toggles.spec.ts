import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isToggleOpen, setToggleOpen, type ToggleMemory } from './open-toggles'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'
import { toggleMemoryOf } from './toggle-memory'

beforeEach(() => window.localStorage.clear())
afterEach(closeEditedPages)

const TWO = ':::details[Klappe]\nInnen\n:::\n\n:::details[Klappe]\nAuch\n:::'

function openTitles({ editor }: EditedPage): string[] {
  const titles: string[] = []
  editor.state.doc.descendants((node, at) => void (node.type.name === 'toggle' && isToggleOpen(editor.state, at) && titles.push(`${node.firstChild?.textContent}/${node.child(1).textContent}`)))
  return titles
}

const placesOfToggles = ({ editor }: EditedPage): number[] => {
  const places: number[] = []
  editor.state.doc.forEach((node, at) => void (node.type.name === 'toggle' && places.push(at)))
  return places
}

describe('an open toggle', () => {
  it('stays open when the page is opened again on this device', () => {
    const page = editPage(TWO, toggleMemoryOf('seite'))
    expect(openTitles(page)).toEqual([])
    setToggleOpen(page.editor, placesOfToggles(page)[1] ?? 0, true)
    expect(openTitles(editPage(TWO, toggleMemoryOf('seite')))).toEqual(['Klappe/Auch'])
    expect(openTitles(editPage(TWO, toggleMemoryOf('andere')))).toEqual([])
    setToggleOpen(page.editor, placesOfToggles(page)[1] ?? 0, false)
    expect(openTitles(editPage(TWO, toggleMemoryOf('seite')))).toEqual([])
  })

  it('stays open while others are written above it, it is renamed or it is moved', () => {
    const page = editPage(TWO, toggleMemoryOf('seite'))
    setToggleOpen(page.editor, placesOfToggles(page)[1] ?? 0, true)
    page.editor.commands.insertContentAt(0, { type: 'paragraph' })
    page.editor.commands.insertContentAt((placesOfToggles(page)[1] ?? 0) + 2, 'Neue ')
    expect(openTitles(page)).toEqual(['Neue Klappe/Auch'])
    const at = placesOfToggles(page)[1] ?? 0
    const toggle = page.editor.state.doc.nodeAt(at)
    if (toggle) page.editor.view.dispatch(page.editor.state.tr.delete(at, at + toggle.nodeSize).insert(0, toggle))
    expect(openTitles(page)).toEqual(['Neue Klappe/Auch'])
    expect(openTitles(editPage(page.written(), toggleMemoryOf('seite')))).toEqual(['Neue Klappe/Auch'])
  })

  it('opens for a caret that goes inside, so nobody writes where nothing shows', () => {
    const page = editPage(TWO)
    page.caretAt('Innen')
    expect(openTitles(page)).toEqual(['Klappe/Innen'])
  })

  it('lets go of the caret when it closes', () => {
    const page = editPage(TWO)
    page.caretAt('Innen')
    setToggleOpen(page.editor, 0, false)
    expect(openTitles(page)).toEqual([])
    expect(page.caret()).toBe('Klappe|')
  })
})

describe('what a device remembers of toggles', () => {
  const memoryOf = (page: string): ToggleMemory => toggleMemoryOf(page)

  it('is kept for the pages opened last', () => {
    for (let page = 0; page < 60; page += 1) memoryOf(`seite-${page}`).write([`0:${page}`])
    expect(memoryOf('seite-59').read()).toEqual(['0:59'])
    expect(memoryOf('seite-0').read()).toEqual([])
  })

  it.each(['kein JSON', '{}', '[["seite", 3], 4]'])('is nothing where the store holds something else: %s', (stored) => {
    window.localStorage.setItem('pages.open-toggles', stored)
    expect(memoryOf('seite').read()).toEqual([])
    memoryOf('seite').write(['0:Klappe'])
    expect(memoryOf('seite').read()).toEqual(['0:Klappe'])
  })
})

describe('Enter in the title of a toggle', () => {
  const entered = (isOpen: boolean, edge: 'start' | 'end' | 3): EditedPage => {
    const page = editPage(`${TWO.split('\n\n')[0]}\n\nNach`)
    if (isOpen) setToggleOpen(page.editor, 0, true)
    page.caretAt('Klappe', edge === 'end' ? 'end' : 'start')
    if (edge === 3) page.editor.commands.setTextSelection(page.editor.state.selection.from + 3)
    page.press('Enter')
    return page
  }

  it('goes on below a closed one and inside an open one', () => {
    expect(entered(false, 'end').shape()).toEqual(['toggle[toggleSummary:Klappe, paragraph:Innen]', 'paragraph:', 'paragraph:Nach'])
    expect(entered(true, 'end').shape()).toEqual(['toggle[toggleSummary:Klappe, paragraph:, paragraph:Innen]', 'paragraph:Nach'])
  })

  it('takes the words behind the caret along, and none are folded away', () => {
    const page = entered(false, 3)
    expect(page.shape()).toEqual(['toggle[toggleSummary:Kla, paragraph:Innen]', 'paragraph:ppe', 'paragraph:Nach'])
    expect(page.caret()).toBe('|ppe')
  })

  it('makes room above at the very start', () => {
    const page = entered(false, 'start')
    expect(page.shape()).toEqual(['paragraph:', 'toggle[toggleSummary:Klappe, paragraph:Innen]', 'paragraph:Nach'])
    expect(page.caret()).toBe('|Klappe')
  })
})
