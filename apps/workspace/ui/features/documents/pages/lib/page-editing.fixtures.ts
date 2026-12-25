import { Editor, type JSONContent } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { BlockSelection } from './block-selection'
import type { ToggleMemory } from './open-toggles'
import { pageExtensions } from './page-extensions'
import { PageText, pageContent, readPageSource } from './page-source'

export interface EditedPage {
  readonly editor: Editor
  readonly written: () => string
  readonly shape: () => string[]
  readonly press: (key: string, held?: KeyboardEventInit) => boolean
  readonly caretAt: (text: string, edge?: 'start' | 'end') => void
  readonly caret: () => string
  readonly chosen: () => string | null
  readonly placeOf: (text: string) => number
}

const pages: Editor[] = []

export function closeEditedPages(): void {
  for (const editor of pages.splice(0)) {
    editor.view.dom.parentElement?.remove()
    editor.destroy()
  }
}

export const contentOf = (markdown: string): JSONContent => pageContent(readPageSource(markdown))

const shapeOf = (node: PageNode): string => (node.isTextblock ? `${node.type.name}:${node.textContent}` : node.childCount > 0 ? `${node.type.name}[${node.children.map(shapeOf).join(', ')}]` : node.type.name)

type Settings = Partial<Parameters<typeof pageExtensions>[0]>

export function editPage(markdown: string, toggleMemory?: ToggleMemory, settings: Settings = {}): EditedPage {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element,
    extensions: pageExtensions({ placeholder: () => '', taskLabel: (text) => text, openBlockMenu: () => false, toggleMemory, ...settings }),
    content: contentOf(markdown),
  })
  pages.push(editor)
  const textStart = (text: string): number => {
    let found = -1
    editor.state.doc.descendants((node, at) => {
      if (found < 0 && node.isText && node.text?.includes(text)) found = at + node.text.indexOf(text)
    })
    if (found < 0) throw new Error(`"${text}" is not on the page`)
    return found
  }
  return {
    editor,
    written: () => {
      editor.state.doc.check()
      return new PageText().write(editor.state.doc).trimEnd()
    },
    shape: () => editor.state.doc.children.map(shapeOf),
    press: (key, held = {}) => editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, new KeyboardEvent('keydown', { key, ...held }))) ?? false,
    caretAt: (text, edge = 'start') => void editor.commands.setTextSelection(textStart(text) + (edge === 'end' ? text.length : 0)),
    caret: () => {
      const { $from } = editor.state.selection
      return `${$from.parent.textContent.slice(0, $from.parentOffset)}|${$from.parent.textContent.slice($from.parentOffset)}`
    },
    chosen: () => {
      const { doc, selection } = editor.state
      return selection instanceof BlockSelection ? doc.resolve(selection.from).parent.content.cut(selection.$from.parentOffset, selection.$to.parentOffset).content.map(shapeOf).join(', ') : null
    },
    placeOf: (text) => editor.state.doc.resolve(textStart(text)).before(),
  }
}
