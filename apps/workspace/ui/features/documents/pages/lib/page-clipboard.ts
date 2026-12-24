import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { EditorState, Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import type { Slice } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { isInTable } from '@tiptap/pm/tables'
import { COPIED_MARKDOWN } from '@/shared/utils/clipboard-rich'
import { awaitedNameAt } from './awaited-file'
import { copiedText } from './page-copy'
import { pastedHtml, pastedText } from './page-paste'
import { bringFiles, expectPictures, placeAtCaret, placeUnder } from './page-uploads'
import { pasted } from './paste-place'
import { holdsWords } from './pasted-pictures'

const FROM_CODE_EDITOR = 'vscode-editor-data'

const filesMeant = (data: DataTransfer | null): File[] => (data && data.files.length > 0 && !holdsWords(data.getData('text/html')) ? Array.from(data.files) : [])

const paste = (view: EditorView, slice: Slice): void => view.dispatch(pasted(view.state, slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))

function droppedInCell({ tr }: EditorState, slice: Slice, at: number, isMoved: boolean): Transaction | null {
  if (isMoved) tr.deleteSelection()
  const landed = EditorState.create({ doc: tr.doc, selection: TextSelection.near(tr.doc.resolve(tr.mapping.map(at))) })
  if (!isInTable(landed)) return null
  const filled = pasted(landed, slice)
  for (const step of filled.steps) tr.step(step)
  return closeHistory(tr.setSelection(filled.selection.getBookmark().resolve(tr.doc)))
}

export const PageClipboard = Extension.create<{ onPicturesLeftOut: (count: number) => void }>({
  name: 'pageClipboard',
  priority: 200,
  addOptions: () => ({ onPicturesLeftOut: () => undefined }),
  addProseMirrorPlugins() {
    const { editor, options } = this
    let leftOut = 0
    const tellLeftOut = (): void => {
      if (leftOut > 0) options.onPicturesLeftOut(leftOut)
      leftOut = 0
    }
    const textOf = (text: string, view: EditorView, plain = false): Slice | null => pastedText(text, view.state.selection.$from, plain, view.state.schema)
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html) => {
            const found = pastedHtml(html, window.location.origin)
            leftOut = found.leftOut
            expectPictures(editor, found.files)
            return found.html
          },
          clipboardTextParser: (text, _context, plain, view) => textOf(text, view, plain) as Slice,
          clipboardTextSerializer: copiedText,
          handlePaste: (view, event, slice) => {
            const { selection } = view.state
            const files = filesMeant(event.clipboardData)
            if (files.length > 0) {
              leftOut = 0
              void bringFiles(editor, files, { ...placeAtCaret(view.state), awaitedName: awaitedNameAt(view.state.doc, selection.from) })
              return true
            }
            tellLeftOut()
            const isLeftToCode = selection.$from.parent.type.spec.code || (event.clipboardData?.getData(FROM_CODE_EDITOR) && !isInTable(view.state))
            if (isLeftToCode) return false
            const isMarkdown = event.clipboardData?.getData('text/html').includes(COPIED_MARKDOWN)
            const meant = (isMarkdown && textOf(event.clipboardData?.getData('text/plain') ?? '', view)) || slice
            if (meant.size > 0) paste(view, meant)
            return true
          },
          handleDrop: (view, event, slice, moved) => {
            const files = moved ? [] : filesMeant(event.dataTransfer)
            const over = view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (files.length > 0) {
              leftOut = 0
              void bringFiles(editor, files, { at: placeUnder(view, event), awaitedName: over && awaitedNameAt(view.state.doc, over.inside) })
              return true
            }
            tellLeftOut()
            const dropped = over && slice.size > 0 ? droppedInCell(view.state, slice, over.pos, moved) : null
            if (dropped) view.dispatch(dropped.setMeta('uiEvent', 'drop'))
            return dropped !== null
          },
        },
      }),
    ]
  },
})
