import { Extension, type Editor, type JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { awaitedPlace } from './awaited-file'
import { followCaret } from './followed-caret'
import { waitingFile } from './pasted-pictures'
import { isPicture } from './page-upload'

export interface FileHost {
  readonly upload: (file: File) => Promise<JSONContent>
  readonly onFailed: (file: File) => void
  /** Uploaded, and on no page: it was left before they arrived. */
  readonly onLeftBehind: (files: readonly File[]) => void
  readonly waiting: (name: string) => string
}

interface Anchor {
  readonly at: number
  readonly side: 'above' | 'below'
}

interface FileTarget {
  readonly awaitedName?: string | null
  readonly isOnEmptyLine?: boolean
}

export interface FilePlace extends FileTarget {
  readonly at: number
}

interface Upload extends FileTarget {
  readonly id: number
  readonly anchor: Anchor
  readonly files: readonly File[]
  readonly onSettled?: () => void
}

interface Uploads {
  readonly running: readonly Upload[]
  readonly aimed: number | null
}

type Change = { readonly start: readonly Upload[] } | { readonly end: number } | { readonly without: File } | { readonly aimed: number | null }

const key = new PluginKey<Uploads>('pageUploads')
const changeOf = (tr: Transaction, change: Change): Transaction => tr.setMeta(key, change).setMeta('addToHistory', tr.docChanged)

export function blockPlace(doc: PageNode, at: number, side: 'above' | 'below'): number {
  const { image } = doc.type.schema.nodes
  const $at = doc.resolve(Math.min(Math.max(at, 0), doc.content.size))
  for (let depth = $at.depth; image && depth >= 0; depth -= 1) {
    const place = depth === $at.depth ? $at.pos : side === 'above' ? $at.before(depth + 1) : $at.after(depth + 1)
    const $place = doc.resolve(place)
    if ($place.parent.canReplaceWith($place.index(), $place.index(), image)) return place
  }
  return side === 'above' ? 0 : doc.content.size
}

function anchorAt(doc: PageNode, place: number): Anchor {
  const { nodeBefore, nodeAfter } = doc.resolve(place)
  if (nodeBefore) return { at: nodeBefore.isLeaf ? place : place - 1, side: 'below' }
  return { at: nodeAfter && !nodeAfter.isLeaf ? place + 1 : place, side: 'above' }
}

const placeOf = (doc: PageNode, { at, side }: Anchor): number => blockPlace(doc, at, side)
const moved = (anchor: Anchor, mapping: Mappable): Anchor => ({ ...anchor, at: mapping.map(anchor.at, -1) })

let latest = 0
const uploadOf = (doc: PageNode, files: readonly File[], { at, ...place }: FilePlace, onSettled?: () => void): Upload => ({ ...place, id: (latest += 1), anchor: anchorAt(doc, at), files, onSettled })

function changed({ running, aimed }: Uploads, tr: Transaction): Uploads {
  const change = tr.getMeta(key) as Change | undefined
  const followed = tr.docChanged ? running.map((upload) => ({ ...upload, anchor: moved(upload.anchor, tr.mapping) })) : running
  if (!change) return tr.docChanged ? { running: followed, aimed: null } : { running, aimed }
  if ('aimed' in change) return { running: followed, aimed: change.aimed }
  if ('start' in change) return { running: [...followed, ...change.start], aimed: null }
  if ('end' in change) return { running: followed.filter(({ id }) => id !== change.end), aimed }
  return { running: followed.map((upload) => ({ ...upload, files: upload.files.filter((file) => file !== change.without) })), aimed }
}

const PLACEHOLDER = 'my-3 select-none'
const PICTURE = 'border-base rounded-surface block h-auto max-h-[70svh] max-w-full border opacity-50'
const WORDS = 'text-muted-foreground mt-1 flex items-center gap-2 text-xs'
const SPINNER = 'border-input border-t-foreground size-3 shrink-0 animate-spin rounded-full border-2 motion-reduce:animate-none'
const AIMED = 'pointer-events-none relative z-20 h-0'
const AIMED_LINE = 'bg-ring absolute inset-x-0 -top-0.5 h-0.75 rounded-full'

const withClass = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, className: string, ...inside: (Node | string)[]): HTMLElementTagNameMap[Tag] => {
  const element = document.createElement(tag)
  element.className = className
  element.append(...inside)
  return element
}

function placeholder(file: File, words: string): { element: HTMLElement; release: () => void } {
  const says = withClass('span', WORDS, withClass('span', SPINNER), words)
  const element = withClass('div', PLACEHOLDER, says)
  element.contentEditable = 'false'
  element.setAttribute('role', 'status')
  element.dataset.testid = 'page-upload'
  if (!isPicture(file)) return { element, release: () => undefined }
  const address = URL.createObjectURL(file)
  const picture = withClass('img', PICTURE)
  picture.src = address
  picture.alt = ''
  element.prepend(picture)
  return { element, release: () => URL.revokeObjectURL(address) }
}

const numbers = new WeakMap<File, number>()
const numberOf = (file: File): number => {
  const number = numbers.get(file) ?? (latest += 1)
  numbers.set(file, number)
  return number
}

function shown({ running, aimed }: Uploads, doc: PageNode, waiting: FileHost['waiting']): DecorationSet {
  const waitingFiles = running.flatMap(({ anchor, files }) => files.map((file) => ({ at: placeOf(doc, anchor), file })))
  const widgets = waitingFiles.map(({ at, file }, order) => {
    let release = (): void => undefined
    const draw = (): HTMLElement => {
      const drawn = placeholder(file, waiting(file.name))
      release = drawn.release
      return drawn.element
    }
    return Decoration.widget(at, draw, { key: `upload-${numberOf(file)}`, side: order - waitingFiles.length, ignoreSelection: true, stopEvent: () => true, destroy: () => release() })
  })
  const line = aimed === null ? [] : [Decoration.widget(aimed, () => withClass('div', AIMED, withClass('div', AIMED_LINE)), { key: `aimed-${aimed}`, side: -1000, ignoreSelection: true })]
  return DecorationSet.create(doc, [...line, ...widgets])
}

function placeFiles(tr: Transaction, upload: Upload, blocks: readonly PageNode[]): void {
  const [first, ...rest] = blocks
  const card = upload.awaitedName ? awaitedPlace(tr.doc, upload.awaitedName) : null
  const place = placeOf(tr.doc, upload.anchor)
  const start = tr.steps.length
  if (first && card) tr.replaceWith(card.from, card.to, first.type.name === 'image' ? first.type.create({ ...first.attrs, alt: upload.awaitedName }) : first)
  const inserted = Fragment.from(card ? rest : [...blocks])
  const at = blockPlace(tr.doc, tr.mapping.slice(start).map(place), 'below')
  if (inserted.size > 0) tr.insert(at, inserted)
  const $line = tr.doc.resolve(at + inserted.size)
  const line = $line.nodeAfter
  const isLeftOver = upload.isOnEmptyLine && line?.type.name === 'paragraph' && line.content.size === 0 && tr.selection.$head.parent !== line
  if (isLeftOver && tr.doc.resolve($line.pos + line.nodeSize).nodeAfter?.isTextblock) tr.delete($line.pos, $line.pos + line.nodeSize)
}

function askBeforeClosing(): () => void {
  const ask = (event: BeforeUnloadEvent): void => event.preventDefault()
  window.addEventListener('beforeunload', ask)
  return () => window.removeEventListener('beforeunload', ask)
}

async function run(view: EditorView, upload: Upload, host: FileHost): Promise<void> {
  const mayClose = askBeforeClosing()
  const uploaded = await Promise.all(
    upload.files.map((file) =>
      host.upload(file).catch(() => {
        host.onFailed(file)
        if (!view.isDestroyed) view.dispatch(changeOf(view.state.tr, { without: file }))
        return null
      })
    )
  )
  mayClose()
  upload.onSettled?.()
  if (view.isDestroyed) {
    const leftBehind = upload.files.filter((_, at) => uploaded[at])
    if (leftBehind.length > 0) host.onLeftBehind(leftBehind)
    return
  }
  const { schema, tr } = view.state
  const here = key.getState(view.state)?.running.find(({ id }) => id === upload.id)
  const blocks = uploaded.flatMap((block) => (block ? [schema.nodeFromJSON(block)] : []))
  if (here && blocks.length > 0) placeFiles(tr, here, blocks)
  view.dispatch(changeOf(closeHistory(tr), { end: upload.id }))
}

function pastedPictures({ doc, tr }: EditorState, take: (pasted: number) => File | null): Transaction | null {
  const found: { at: number; size: number; file: File | null }[] = []
  doc.descendants((node, at) => {
    const pasted = node.type.name === 'image' ? waitingFile(node.attrs.src) : null
    if (pasted !== null) found.push({ at, size: node.nodeSize, file: take(pasted) })
    return !node.isTextblock
  })
  if (found.length === 0) return null
  for (const { at, size } of found.toReversed()) tr.deleteRange(at, at + size)
  const start = found.flatMap(({ at, file }) => (file ? [uploadOf(tr.doc, [file], { at: blockPlace(tr.doc, tr.mapping.map(at), 'below') })] : []))
  return tr.setMeta(key, { start } satisfies Change)
}

const pastedFiles = new WeakMap<Editor, readonly File[]>()

export const expectPictures = (editor: Editor, files: readonly File[]): void => void pastedFiles.set(editor, files)

const holdsFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') ?? false

export const PageUploads = Extension.create<{ host: FileHost }>({
  name: 'pageUploads',
  addOptions: () => ({ host: { upload: () => Promise.reject(new Error('Nowhere to upload to')), onFailed: () => undefined, onLeftBehind: () => undefined, waiting: (name) => name } }),
  extendNodeSchema: () => ({ disableDropCursor: (view: EditorView, _over: unknown, event: DragEvent) => !view.dragging && holdsFiles(event) }),
  addProseMirrorPlugins() {
    const { host } = this.options
    const { editor } = this
    return [
      new Plugin<Uploads>({
        key,
        state: { init: () => ({ running: [], aimed: null }), apply: (tr, uploads) => changed(uploads, tr) },
        appendTransaction: (transactions, _before, state) => {
          const files = pastedFiles.get(editor) ?? []
          return files.length > 0 && transactions.some(({ docChanged }) => docChanged) ? pastedPictures(state, (pasted) => files[pasted] ?? null) : null
        },
        view: (view) => {
          const started = new Set<number>()
          return {
            update: ({ state }) => {
              for (const upload of key.getState(state)?.running ?? []) {
                if (started.has(upload.id)) continue
                started.add(upload.id)
                void run(view, upload, host)
              }
            },
          }
        },
        props: {
          decorations: (state) => {
            const uploads = key.getState(state)
            return uploads && (uploads.running.length > 0 || uploads.aimed !== null) ? shown(uploads, state.doc, host.waiting) : null
          },
          handleDOMEvents: {
            dragover: (view, event) => {
              if (!view.dragging && holdsFiles(event)) aimAt(view, placeUnder(view, event))
              return false
            },
            dragleave: (view, event) => {
              if (!(event.relatedTarget instanceof globalThis.Node && view.dom.contains(event.relatedTarget))) aimAt(view, null)
              return false
            },
          },
        },
      }),
    ]
  },
})

export const bringFiles = ({ view }: Editor, files: readonly File[], place: FilePlace): Promise<void> =>
  new Promise((settled) => {
    if (files.length === 0) return settled()
    const { doc, tr } = view.state
    followCaret(view)
    view.dispatch(changeOf(tr, { start: [uploadOf(doc, files, place, settled)] }))
  })

export function placeAtCaret({ doc, selection: { $to } }: Pick<EditorState, 'doc' | 'selection'>): FilePlace {
  const isEmptyLine = $to.parent.type.name === 'paragraph' && $to.parent.content.size === 0
  const above = isEmptyLine ? $to.before() : null
  if (above !== null && blockPlace(doc, above, 'above') === above) return { at: above, isOnEmptyLine: true }
  return { at: blockPlace(doc, $to.pos, 'below') }
}

export function placeUnder(view: EditorView, { clientX, clientY }: MouseEvent): number {
  const { doc } = view.state
  const over = view.posAtCoords({ left: clientX, top: clientY })
  if (!over) return doc.content.size
  const leaf = over.inside >= 0 ? doc.nodeAt(over.inside) : null
  const isBlock = leaf?.isBlock === true && leaf.isLeaf
  const above = isBlock ? over.inside : blockPlace(doc, over.pos, 'above')
  const below = isBlock ? over.inside + leaf.nodeSize : blockPlace(doc, over.pos, 'below')
  const element = view.nodeDOM(above)
  const isTable = doc.nodeAt(above)?.type.name === 'table'
  if (isTable || !(element instanceof HTMLElement)) return below
  const { top, height } = element.getBoundingClientRect()
  return clientY < top + height / 2 ? above : below
}

function aimAt(view: EditorView, place: number | null): void {
  if (key.getState(view.state)?.aimed !== place) view.dispatch(changeOf(view.state.tr, { aimed: place }))
}
