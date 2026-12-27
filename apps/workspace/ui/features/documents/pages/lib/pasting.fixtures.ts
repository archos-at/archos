import type { JSONContent } from '@tiptap/core'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'

export interface Clipboard {
  readonly html?: string
  readonly text?: string
  readonly files?: readonly File[]
  readonly from?: Readonly<Record<string, string>>
}

export interface UploadInHand {
  readonly file: File
  readonly arrive: () => Promise<void>
  readonly fail: () => Promise<void>
}

export interface PastingPage extends EditedPage {
  readonly paste: (clipboard: Clipboard) => void
  readonly drop: (clipboard: Clipboard, at: { pos: number; inside?: number; y?: number }) => void
  readonly copied: () => { html: string; text: string }
  readonly undo: () => void
  readonly uploads: UploadInHand[]
  readonly failed: string[]
  readonly leftBehind: string[]
  readonly leftOut: number[]
}

export const picture = (name: string): File => new File(['x'], name, { type: 'image/png' })

const dataOf = ({ html = '', text = '', files = [], from = {} }: Clipboard) => {
  const data: Readonly<Record<string, string>> = { 'text/html': html, 'text/plain': text, ...from }
  return { files, types: [...Object.keys(data).filter((type) => data[type]), ...(files.length > 0 ? ['Files'] : [])], getData: (type: string) => data[type] ?? '', setData: () => undefined, clearData: () => undefined }
}

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 6; turn += 1) await Promise.resolve()
}

export { closeEditedPages }

export function pastingPage(markdown: string): PastingPage {
  const uploads: UploadInHand[] = []
  const failed: string[] = []
  const leftBehind: string[] = []
  const leftOut: number[] = []
  const upload = (file: File) =>
    new Promise<JSONContent>((resolve, reject) => {
      uploads.push({
        file,
        arrive: () => (resolve({ type: 'image', attrs: { src: `/api/documents/${file.name}/file` } }), settled()),
        fail: () => (reject(new Error('offline')), settled()),
      })
    })
  const page = editPage(markdown, undefined, {
    files: { upload, onFailed: ({ name }) => void failed.push(name), onLeftBehind: (files) => void leftBehind.push(...files.map(({ name }) => name)), waiting: (name) => `… ${name}` },
    onPicturesLeftOut: (count) => void leftOut.push(count),
  })
  const { editor } = page
  const send = (type: string, name: string, clipboard: Clipboard, more: object = {}) =>
    editor.view.dom.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { [name]: dataOf(clipboard), ...more }))
  return {
    ...page,
    uploads,
    failed,
    leftBehind,
    leftOut,
    paste: (clipboard) => void send('paste', 'clipboardData', clipboard),
    drop: (clipboard, { pos, inside = -1, y = 0 }) => {
      Object.assign(editor.view, { posAtCoords: () => ({ pos, inside }) })
      send('drop', 'dataTransfer', clipboard, { clientX: 0, clientY: y })
    },
    copied: () => {
      const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content())
      return { html: dom.innerHTML, text }
    },
    undo: () => void editor.commands.undo(),
  }
}
