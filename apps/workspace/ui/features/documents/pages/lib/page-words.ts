import { getTextSerializersFromSchema } from '@tiptap/core'
import type { Node as PageNode } from '@tiptap/pm/model'
import { MAX_PASSAGE_CHARS, quoteOf, type Passage } from '@/lib/annotations/passage-wire'
import type { TextSpan } from '../../lib/passage-anchor'
import { CITATION } from './page-citations'

export interface PagePlace {
  readonly from: number
  readonly to: number
}

interface Stretch extends PagePlace {
  readonly at: number
  readonly length: number
  readonly isWhole: boolean
}

export interface PageWords {
  readonly text: string
  readonly stretches: readonly Stretch[]
}

export function wordsOf(page: PageNode): PageWords {
  const spoken = getTextSerializersFromSchema(page.type.schema)
  const stretches: Stretch[] = []
  let text = ''
  page.descendants((node, pos, parent, index) => {
    if (text !== '' && (node.isTextblock || (node.isLeaf && node.isBlock))) text += '\n'
    if (!node.isLeaf || node.type.name === CITATION) return
    const words = node.isText ? (node.text ?? '') : (spoken[node.type.name]?.({ node, pos, parent: parent ?? page, index, range: { from: pos, to: pos + node.nodeSize } }) ?? '')
    if (words === '') return
    stretches.push({ at: text.length, length: words.length, from: pos, to: pos + node.nodeSize, isWhole: !node.isText })
    text += words
  })
  return { text, stretches }
}

export function placeOf({ stretches }: PageWords, { start, end }: TextSpan): PagePlace | null {
  const first = stretches.find(({ at, length }) => start < at + length)
  const last = stretches.findLast(({ at }) => at < end)
  if (!first || !last || last.at < first.at) return null
  const from = first.isWhole ? first.from : first.from + Math.max(0, start - first.at)
  const to = last.isWhole ? last.to : last.from + Math.min(last.length, end - last.at)
  return to > from ? { from, to } : null
}

export function quoteAt({ text, stretches }: PageWords, { from, to }: PagePlace): Passage | null {
  const covered = stretches.filter((stretch) => stretch.from < to && stretch.to > from)
  const first = covered[0]
  const last = covered[covered.length - 1]
  if (!first || !last) return null
  const start = first.at + (first.isWhole ? 0 : Math.max(0, from - first.from))
  const end = last.at + (last.isWhole ? last.length : Math.min(last.length, to - last.from))
  const picked = text.slice(start, end)
  const trimmed = start + picked.length - picked.trimStart().length
  const until = Math.min(start + picked.trimEnd().length, trimmed + MAX_PASSAGE_CHARS)
  return until > trimmed ? quoteOf(text, { start: trimmed, end: until }) : null
}
