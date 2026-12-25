import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import type { EditorChange } from '@/components/ui/trigger-menu'
import { FROM_OTHERS } from './edit-origin'
import { PAGE_SCHEMA } from './page-schema'
import { pageContent, readPageSource } from './page-source'
import { pageTextAdapter } from './text-adapter'

let editor: Editor | null = null
const open = (markdown: string): Editor => {
  const element = document.body.appendChild(document.createElement('div'))
  editor = new Editor({ element, extensions: PAGE_SCHEMA, content: pageContent(readPageSource(markdown)) })
  return editor
}
const caretAfter = (page: Editor, words: string): number => {
  let found = -1
  page.state.doc.descendants((node, at) => {
    if (node.isText && node.text?.includes(words)) found = at + node.text.indexOf(words) + words.length
  })
  page.commands.setTextSelection(found)
  return found
}

afterEach(() => {
  editor?.view.dom.parentElement?.remove()
  editor?.destroy()
  editor = null
})

describe('the text a menu at the caret reads', () => {
  it('starts with a line break where the line starts, and places its first character', () => {
    const page = open('oben\n\n/tab')
    const caret = caretAfter(page, '/tab')
    expect(pageTextAdapter(page).textBefore(20)).toEqual({ text: '\n/tab', offset: caret - 5 })
    expect(pageTextAdapter(page).textBefore(2)).toEqual({ text: 'ab', offset: caret - 2 })
  })

  it('is withheld in code, where a slash is a slash', () => {
    const page = open('```\na/b\n```\n\nund `c/d`')
    caretAfter(page, 'a/b')
    expect(pageTextAdapter(page).textBefore(5)).toBeNull()
    caretAfter(page, 'c/d')
    expect(pageTextAdapter(page).textBefore(5)).toBeNull()
  })

  it('counts a linked page as one character', () => {
    const page = open('[Dach](/app/projects/p1/files?doc=0f8fad5b-d9cb-469f-a165-70867728950e) @an')
    caretAfter(page, ' @an')
    expect(pageTextAdapter(page).textBefore(10)?.text).toBe('\n\uFFFC @an')
  })
})

describe('the changes a menu at the caret hears', () => {
  const listenTo = (page: Editor): EditorChange[] => {
    const heard: EditorChange[] = []
    pageTextAdapter(page).subscribe((change) => heard.push(change))
    return heard
  }

  it('name what was typed and where', () => {
    const page = open('Dach')
    const caret = caretAfter(page, 'Dach')
    const heard = listenTo(page)
    page.view.dispatch(page.state.tr.insertText('/'))
    expect(heard).toEqual([{ type: 'input', range: { start: caret, end: caret }, inserted: '/', user: true }])
  })

  it('tell a colleague’s edit from the person’s own', () => {
    const page = open('Dach')
    const heard = listenTo(page)
    page.view.dispatch(page.state.tr.insertText('/', 1).setMeta(FROM_OTHERS, true))
    expect(heard).toMatchObject([{ type: 'input', user: false }])
  })

  it('stop once the menu is gone', () => {
    const page = open('Dach')
    const heard: EditorChange[] = []
    pageTextAdapter(page).subscribe((change) => heard.push(change))()
    page.view.dispatch(page.state.tr.insertText('/'))
    expect(heard).toEqual([])
  })
})

it('undoes a choice in one step, without the typing before it', () => {
  const page = open('Dach')
  const caret = caretAfter(page, 'Dach')
  page.view.dispatch(page.state.tr.insertText(' /x'))
  pageTextAdapter(page).replace({ start: caret + 1, end: caret + 3 }, 'Hinweis')
  expect(page.state.doc.textContent).toBe('Dach Hinweis')
  page.commands.undo()
  expect(page.state.doc.textContent).toBe('Dach /x')
})
