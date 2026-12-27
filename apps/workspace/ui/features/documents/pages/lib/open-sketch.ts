import { Extension, type Editor, type JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { readSketchFence, type SceneSkeleton } from '@/lib/diagrams/sketch-fence'
import { deleteRun } from './block-moves'
import { sourceTextOf } from './source-text'
import { blockPlace } from './page-uploads'

/** The title a picture carries in the page's text when it holds a drawing that can be drawn on. */
export const SKETCH_TITLE = 'sketch'

interface Place {
  readonly from: number
  readonly to: number
}

/** The drawing under way: where it will stand, the block it takes the place of, and the element it is drawn in. */
export interface OpenSketch extends Place {
  readonly host: HTMLElement
}

export type SketchStart = { readonly elements: readonly SceneSkeleton[]; readonly title: string | null } | { readonly picture: string }

type Change = { readonly sketch: OpenSketch | null }

const EXCALIDRAW_FENCE = /^\s*(?:`{3,}|~{3,})excalidraw\s/i
const key = new PluginKey<OpenSketch | null>('pageOpenSketch')

export const openSketchOf = (state: EditorState): OpenSketch | null => key.getState(state) ?? null

/** What drawing on this block starts with; null when it is no sketch, or one that cannot be read. */
export function sketchStartOf({ type, attrs }: PageNode): SketchStart | null {
  if (type.name === 'image') return attrs.title === SKETCH_TITLE ? { picture: String(attrs.src) } : null
  if (type.name !== 'source' || !EXCALIDRAW_FENCE.test(String(attrs.value))) return null
  const fence = readSketchFence(sourceTextOf(String(attrs.value)).text)
  return fence.ok ? { elements: fence.elements, title: fence.title } : null
}

function moved({ from, to, host }: OpenSketch, mapping: Mappable): OpenSketch {
  const place = { from: mapping.map(from, 1), to: mapping.map(to, -1) }
  if (from < to && place.from < place.to) return { ...place, host }
  const at = mapping.map(from, -1)
  return { from: at, to: at, host }
}

export function openSketch(editor: Editor, { from, to }: Place): void {
  const open = openSketchOf(editor.state)
  if (open) return open.host.scrollIntoView({ block: 'nearest' })
  const sketch = { from, to, host: document.createElement('div') }
  editor.view.dispatch(editor.state.tr.setMeta(key, { sketch } satisfies Change).setMeta('addToHistory', false))
  editor.view.dom.blur()
}

const closing = (tr: Transaction): Transaction => tr.setMeta(key, { sketch: null } satisfies Change)

export const closeSketch = ({ state, view }: Editor): void => view.dispatch(closing(state.tr).setMeta('addToHistory', false))

export function putSketch(editor: Editor, picture: JSONContent | null): void {
  const { state, view } = editor
  const open = openSketchOf(state)
  if (!open) return
  const { from, to } = open
  if (!picture) {
    closeSketch(editor)
    if (from < to) deleteRun(editor, { from, to })
    return
  }
  const tr = closing(closeHistory(state.tr))
  const image = state.schema.nodeFromJSON(picture)
  if (from < to) tr.replaceWith(from, to, image)
  else tr.insert(blockPlace(tr.doc, from, 'below'), image)
  view.dispatch(tr)
}

function shown({ from, to, host }: OpenSketch, doc: PageNode): DecorationSet {
  const canvas = Decoration.widget(from, () => host, { key: 'open-sketch', side: -1, ignoreSelection: true, stopEvent: () => true })
  return DecorationSet.create(doc, from < to ? [canvas, Decoration.node(from, to, { class: 'hidden' })] : [canvas])
}

export const OpenSketches = Extension.create({
  name: 'pageOpenSketch',
  addProseMirrorPlugins: () => [
    new Plugin<OpenSketch | null>({
      key,
      state: {
        init: () => null,
        apply: (tr, open) => {
          const change = tr.getMeta(key) as Change | undefined
          if (change) return change.sketch
          return open && tr.docChanged ? moved(open, tr.mapping) : open
        },
      },
      props: {
        decorations: (state) => {
          const open = openSketchOf(state)
          return open && shown(open, state.doc)
        },
      },
    }),
  ],
})
