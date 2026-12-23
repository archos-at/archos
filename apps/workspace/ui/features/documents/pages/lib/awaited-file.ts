import type { Editor, JSONContent, Range } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'

/** A page may name a file that is not here yet; its place waits for the person to bring it. */
export const isAwaitedFile = (node: PageNode | null | undefined): boolean => node?.type.name === 'fileCard' && node.attrs.href === ''

export function awaitedNameAt(doc: PageNode, at: number): string | null {
  const node = at >= 0 && at <= doc.content.size ? doc.nodeAt(at) : null
  return isAwaitedFile(node) ? String(node?.attrs.label) : null
}

function placeOf(doc: PageNode, name: string): Range | null {
  let place: Range | null = null
  doc.descendants((node, at) => {
    if (!place && isAwaitedFile(node) && node.attrs.label === name) place = { from: at, to: at + node.nodeSize }
    return !place && !node.isTextblock
  })
  return place
}

/** Puts what was brought where its name waits, wherever that place has moved to by now. */
export function fillAwaited(editor: Editor, name: string, block: JSONContent): boolean {
  const place = placeOf(editor.state.doc, name)
  return place !== null && editor.chain().insertContentAt(place, block).run()
}
