import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeSketch, openSketch, openSketchOf, putSketch, sketchStartOf } from './open-sketch'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'

const OLD = '/api/documents/00000000-0000-4000-8000-000000000001/file'
const NEW = '/api/documents/00000000-0000-4000-8000-000000000002/file'
const SKETCH = `![Hof](${OLD} "sketch")`
const PICTURE = { type: 'image', attrs: { src: NEW, alt: 'Hof', title: 'sketch' } }
const DRAWN = `![Hof](${NEW} "sketch")`
const FENCE = '```excalidraw\n{"title":"Lage","elements":[{"type":"rectangle","id":"a","x":0,"y":0,"width":80,"height":40}]}\n```'

afterEach(closeEditedPages)

const openAt = ({ editor }: EditedPage, block: number): void => {
  const from = editor.state.doc.children.slice(0, block).reduce((at, { nodeSize }) => at + nodeSize, 0)
  openSketch(editor, { from, to: from + editor.state.doc.child(block).nodeSize })
}
const startOf = (markdown: string) => {
  const block = editPage(markdown).editor.state.doc.firstChild
  return block && sketchStartOf(block)
}

describe('what can be drawn on', () => {
  it('is a picture titled as a sketch, and a sketch written as text', () => {
    expect(startOf(SKETCH)).toEqual({ picture: OLD })
    expect(startOf(FENCE)).toMatchObject({ title: 'Lage', elements: [{ type: 'rectangle' }] })
  })

  it.each([['a photo', `![Hof](${OLD})`], ['a sketch that cannot be read', '```excalidraw\nkaputt\n```'], ['another diagram', '```mermaid\ngraph TD\n```']])('is not %s', (_name, markdown) => {
    expect(startOf(markdown)).toBeNull()
  })
})

describe('a sketch being drawn', () => {
  it('stands where it was started and writes nothing into the page until it is done', () => {
    const page = editPage('Oben\n\nUnten')
    const at = page.placeOf('Unten')
    openSketch(page.editor, { from: at, to: at })
    expect(openSketchOf(page.editor.state)?.host.nextElementSibling).toHaveTextContent('Unten')
    expect(page.written()).toBe('Oben\n\nUnten')
    putSketch(page.editor, PICTURE)
    expect(page.written()).toBe(`Oben\n\n${DRAWN}\n\nUnten`)
    expect(openSketchOf(page.editor.state)).toBeNull()
  })

  it('goes along with what is written above it meanwhile', () => {
    const page = editPage(`Oben\n\n${SKETCH}\n\nUnten`)
    openAt(page, 1)
    page.editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'Ganz oben' }] })
    putSketch(page.editor, PICTURE)
    expect(page.written()).toBe(`Ganz oben\n\nOben\n\n${DRAWN}\n\nUnten`)
  })

  it('is kept when the block it was drawn on is deleted meanwhile', () => {
    const page = editPage(`Oben\n\n${SKETCH}\n\nUnten`)
    openAt(page, 1)
    const { from = 0, to = 0 } = openSketchOf(page.editor.state) ?? {}
    page.editor.view.dispatch(page.editor.state.tr.delete(from, to))
    putSketch(page.editor, PICTURE)
    expect(page.written()).toBe(`Oben\n\n${DRAWN}\n\nUnten`)
  })

  it.each([['a drawn sketch', SKETCH], ['a sketch written as text', FENCE]])('takes the place of %s, and undo gives that back', (_name, before) => {
    const page = editPage(`Oben\n\n${before}\n\nUnten`)
    openAt(page, 1)
    putSketch(page.editor, PICTURE)
    expect(page.written()).toBe(`Oben\n\n${DRAWN}\n\nUnten`)
    page.editor.commands.undo()
    expect(page.written()).toBe(`Oben\n\n${before}\n\nUnten`)
  })

  it('leaves the page as it was when it is cancelled, and takes the block away when everything was erased', () => {
    const page = editPage(`Oben\n\n${SKETCH}\n\nUnten`)
    openAt(page, 1)
    closeSketch(page.editor)
    expect(page.written()).toBe(`Oben\n\n${SKETCH}\n\nUnten`)
    openAt(page, 1)
    putSketch(page.editor, null)
    expect(page.written()).toBe('Oben\n\nUnten')
  })

  it('is not lost to a second one: that shows the first', () => {
    const page = editPage(`${SKETCH}\n\n${SKETCH}`)
    openAt(page, 0)
    const first = openSketchOf(page.editor.state)
    const shown = vi.fn()
    if (first) first.host.scrollIntoView = shown
    openAt(page, 1)
    expect(openSketchOf(page.editor.state)).toBe(first)
    expect(shown).toHaveBeenCalledOnce()
  })
})
