import { editPage, type EditedPage } from './page-editing.fixtures'

export { closeEditedPages, contentOf } from './page-editing.fixtures'

export interface WrittenPage extends EditedPage {
  readonly type: (text: string) => void
  readonly undo: () => void
  readonly redo: () => void
  readonly marked: () => string
}

const SIGNS: Record<string, string> = { bold: 'b', italic: 'i', strike: 's', code: 'c', link: 'a' }

/** A page written on key by key, the way the browser hands the keys to the editor. */
export function writePage(...given: Parameters<typeof editPage>): WrittenPage {
  const page = editPage(...given)
  const { editor } = page
  const put = (text: string): void => {
    const { from, to } = editor.state.selection
    const insert = () => editor.state.tr.insertText(text, from, to)
    if (!editor.view.someProp('handleTextInput', (handle) => handle(editor.view, from, to, text, insert))) editor.view.dispatch(insert())
  }
  return {
    ...page,
    type: (text) => {
      for (const letter of text) put(letter)
    },
    undo: () => void editor.commands.undo(),
    redo: () => void editor.commands.redo(),
    marked: () => {
      const parts: string[] = []
      editor.state.doc.descendants((node) => {
        if (!node.isText) return
        const names = node.marks.map(({ type }) => SIGNS[type.name] ?? type.name).join('')
        parts.push(names ? `<${names}>${node.text}</>` : (node.text ?? ''))
      })
      return parts.join('')
    },
  }
}
