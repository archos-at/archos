import type { Editor } from '@tiptap/core'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { OPEN_POINTS_DIRECTIVE } from '@/lib/text/page-directives'
import { pageContent, readPageSource } from './page-source'
import { carryStarter } from './starter-in-text'

export const PAGE_STARTERS = ['meeting', 'visit', 'decision', 'overview'] as const
export type PageStarter = (typeof PAGE_STARTERS)[number]

const NEEDS_PROJECT: ReadonlySet<PageStarter> = new Set(['overview'])

export const startersFor = ({ projectId }: { projectId: string | null }): PageStarter[] =>
  PAGE_STARTERS.filter((starter) => projectId !== null || !NEEDS_PROJECT.has(starter))

interface Gap {
  readonly at: number
  readonly behindLabel: boolean
}

function firstGap({ doc }: Pick<EditorState, 'doc'>): Gap | null {
  let gap: Gap | null = null
  doc.descendants((node, at) => {
    if (gap || !node.isTextblock) return gap === null
    const behindLabel = node.textContent.endsWith(':')
    if (node.content.size === 0 || behindLabel) gap = { at: at + 1 + node.content.size, behindLabel }
    return false
  })
  return gap
}

const ANY_OPEN_POINTS = `::${OPEN_POINTS_DIRECTIVE}\n`

/** Fills an empty page with a starter's text, the caret where the first answer goes; one undo takes it back, with the title it proposes. */
export function startWith(editor: Editor, markdown: string, projectId: string | null, title: string): void {
  const text = markdown.replace(ANY_OPEN_POINTS, projectId ? `::${OPEN_POINTS_DIRECTIVE}{project="${projectId}"}\n` : '')
  const page = editor.schema.nodeFromJSON(pageContent(readPageSource(text)))
  const { tr, doc } = editor.state
  tr.replaceWith(0, doc.content.size, page.content)
  const gap = firstGap(tr)
  if (gap) {
    if (gap.behindLabel) tr.insert(gap.at, editor.schema.text(' '))
    tr.setSelection(TextSelection.create(tr.doc, gap.at + (gap.behindLabel ? 1 : 0)))
  }
  editor.view.dispatch(carryStarter(tr, title).scrollIntoView())
  editor.view.focus()
}
