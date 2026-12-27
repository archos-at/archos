import { getMarkRange, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { EditorView } from '@tiptap/pm/view'

export interface LinkSpan {
  readonly from: number
  readonly to: number
  readonly href: string
  readonly title: string | null
}

export function linkSpanAt({ state }: Pick<EditorView, 'state'>, at: number): LinkSpan | null {
  const { link } = state.schema.marks
  const mark = link?.isInSet(state.doc.resolve(at).nodeAfter?.marks ?? [])
  const range = link && mark && getMarkRange(state.doc.resolve(at), link, mark.attrs)
  return range ? { from: range.from, to: range.to, href: String(mark.attrs.href ?? ''), title: (mark.attrs.title as string | null) ?? null } : null
}

export function writeLink({ state, view }: Editor, { from, to }: Pick<LinkSpan, 'from' | 'to'>, next: Pick<LinkSpan, 'href' | 'title'> | null): void {
  const { link } = state.schema.marks
  if (!link) return
  const tr = state.tr.removeMark(from, to, link)
  view.dispatch(closeHistory(next ? tr.addMark(from, to, link.create(next)) : tr))
}
