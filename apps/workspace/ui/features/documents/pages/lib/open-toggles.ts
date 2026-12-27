import { Extension, type Editor } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { isFromOthers } from './edit-origin'

export interface ToggleMemory {
  readonly read: () => readonly string[]
  readonly write: (open: readonly string[]) => void
}

type OpenPlaces = ReadonlySet<number>
interface Turned {
  readonly at: number
  readonly open: boolean
}

const KEY = new PluginKey<OpenPlaces>('openToggles')
const NAME_LENGTH = 80
const NO_MEMORY: ToggleMemory = { read: () => [], write: () => undefined }

export const isToggle = (node: PageNode | null | undefined): node is PageNode => node?.type.name === 'toggle'
const titleOf = (toggle: PageNode | null): string => toggle?.firstChild?.textContent ?? ''
const isUnwritten = (toggle: PageNode): boolean => titleOf(toggle) === '' || (toggle.childCount === 2 && toggle.child(1).isTextblock && toggle.child(1).content.size === 0)

function togglesIn(doc: PageNode): Map<number, PageNode> {
  const found = new Map<number, PageNode>()
  doc.descendants((node, at) => {
    if (isToggle(node)) found.set(at, node)
    return !node.isTextblock
  })
  return found
}

function namedToggles(doc: PageNode): Map<number, string> {
  const seen = new Map<string, number>()
  const names = new Map<number, string>()
  for (const [at, node] of togglesIn(doc)) {
    const title = titleOf(node).slice(0, NAME_LENGTH)
    const order = seen.get(title) ?? 0
    seen.set(title, order + 1)
    names.set(at, `${order}:${title}`)
  }
  return names
}

function broughtBy({ doc, mapping }: Transaction): Map<number, PageNode> {
  const brought = new Map<number, PageNode>()
  mapping.maps.forEach((map, step) => {
    const later = mapping.slice(step + 1)
    map.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      const from = later.map(newFrom, -1)
      const to = Math.min(later.map(newTo, 1), doc.content.size)
      doc.nodesBetween(from, to, (node, at) => {
        if (isToggle(node) && at >= from && at < to) brought.set(at, node)
        return !node.isTextblock
      })
    })
  })
  return brought
}

function followed(open: OpenPlaces, tr: Transaction): Set<number> {
  const kept = new Set<number>()
  const taken: string[] = []
  for (const at of open) {
    const { pos, deletedAfter } = tr.mapping.mapResult(at, 1)
    if (!deletedAfter && isToggle(tr.doc.nodeAt(pos))) kept.add(pos)
    else taken.push(titleOf(tr.before.nodeAt(at)))
  }
  for (const [at, node] of broughtBy(tr)) if (taken.includes(titleOf(node)) || (!isFromOthers(tr) && isUnwritten(node))) kept.add(at)
  return kept
}

function writtenIn({ selection: { $from, $to } }: Transaction): number[] {
  const around: number[] = []
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth -= 1) if (isToggle($from.node(depth)) && $to.index(depth) > 0) around.push($from.before(depth))
  return around
}

function applied(tr: Transaction, before: OpenPlaces): OpenPlaces {
  const open = tr.docChanged ? followed(before, tr) : new Set(before)
  if (tr.selectionSet) for (const at of writtenIn(tr)) open.add(at)
  const turned = tr.getMeta(KEY) as Turned | undefined
  if (turned?.open) open.add(turned.at)
  else if (turned) open.delete(turned.at)
  return open.size === before.size && [...open].every((at) => before.has(at)) ? before : open
}

export const isToggleOpen = (state: EditorState, at: number): boolean => KEY.getState(state)?.has(at) ?? true

function closedAround(state: EditorState, at: number): number[] {
  const $at = state.doc.resolve(Math.min(at, state.doc.content.size))
  const closed: number[] = []
  for (let depth = $at.depth; depth > 0; depth -= 1) if (isToggle($at.node(depth)) && $at.index(depth) > 0 && !isToggleOpen(state, $at.before(depth))) closed.push($at.before(depth))
  return closed
}

export const isFoldedAway = (state: EditorState, at: number): boolean => closedAround(state, at).length > 0

export const openToggle = (tr: Transaction, at: number): Transaction => tr.setMeta(KEY, { at, open: true } satisfies Turned)

export function setToggleOpen(editor: Editor, at: number, open: boolean): void {
  const { doc, selection, tr } = editor.state
  const toggle = doc.nodeAt(at)
  if (!isToggle(toggle)) return
  const titleEnd = at + (toggle.firstChild?.nodeSize ?? 2)
  if (!open && selection.to > titleEnd && selection.from < at + toggle.nodeSize) tr.setSelection(TextSelection.create(doc, titleEnd))
  editor.view.dispatch(tr.setMeta(KEY, { at, open } satisfies Turned))
}

export function unfoldAround(editor: Editor, at: number): void {
  for (const toggle of closedAround(editor.state, at)) setToggleOpen(editor, toggle, true)
}

/** Which toggles stand open, for the keys, the drops and the blocks alike; a device remembers it for each page. */
export const OpenToggles = Extension.create<{ memory: ToggleMemory }>({
  name: 'openToggles',
  addOptions: () => ({ memory: NO_MEMORY }),
  addProseMirrorPlugins() {
    const { editor, options } = this
    const { memory } = options
    const openAtFirst = (doc: PageNode): OpenPlaces => {
      const names = namedToggles(doc)
      const remembered = new Set(memory.read())
      return new Set([...togglesIn(doc)].filter(([at, node]) => remembered.has(names.get(at) ?? '') || (editor.isEditable && titleOf(node) === '')).map(([at]) => at))
    }
    return [
      new Plugin<OpenPlaces>({
        key: KEY,
        state: { init: (_config, { doc }) => openAtFirst(doc), apply: applied },
        view: () => {
          let written = JSON.stringify(memory.read())
          return {
            update: ({ state }, before) => {
              const open = KEY.getState(state)
              if (!open || (open === KEY.getState(before) && (open.size === 0 || state.doc === before.doc))) return
              const names = [...namedToggles(state.doc)].filter(([at]) => open.has(at)).map(([, name]) => name)
              const next = JSON.stringify(names)
              if (next === written) return
              written = next
              memory.write(names)
            },
          }
        },
      }),
    ]
  },
})
