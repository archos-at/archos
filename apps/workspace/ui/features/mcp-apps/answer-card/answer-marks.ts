import type { Root, RootContent, Text } from 'mdast'
import { splitReportSources } from '@/features/layout/report-sources'
import { VERIFICATION_MARKERS } from '@/lib/agent-asks/ask-wire'
import type { CardSource } from './ask-of-result'

export const CITE_TAG = 'answer-cite'
export const UNVERIFIED_TAG = 'answer-unverified'

export type Unverified = 'citation' | 'quote'

export interface CardReference {
  number: number
  label: string
  url?: string
  source?: CardSource
}

const PLAIN_TO_UNVERIFIED: Readonly<Record<string, Unverified>> = {
  [VERIFICATION_MARKERS['[Beleg nicht verifiziert]']]: 'citation',
  [VERIFICATION_MARKERS['[nicht wörtlich in der Quelle belegt]']]: 'quote',
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const MARKS = new RegExp(
  `\\[(\\d{1,3})\\]|(${Object.keys(PLAIN_TO_UNVERIFIED).map(escaped).join('|')})`,
  'g',
)

const LISTED_URL = /\s+[—–-]\s+(https?:\/\/\S+)\s*$/

export interface CardBody {
  markdown: string
  references: ReadonlyMap<number, CardReference>
  unnumbered: readonly CardSource[]
}

export function cardBodyOf(text: string, sources: readonly CardSource[]): CardBody {
  const split = splitReportSources(text, { unnumbered: true })
  const references = new Map<number, CardReference>()
  for (const source of sources) {
    if (source.number === undefined || references.has(source.number)) continue
    references.set(source.number, { number: source.number, label: source.citation, url: source.url, source })
  }
  for (const entry of split.entries) {
    if (references.has(entry.number)) continue
    const url = entry.markdown.match(LISTED_URL)?.[1]
    const label = entry.markdown.replace(LISTED_URL, '').trim()
    references.set(entry.number, { number: entry.number, label, ...(url && { url }) })
  }
  const unnumbered = sources.filter((source) => source.number === undefined)
  return { markdown: split.body, references, unnumbered }
}

const LAST_WORD = /(\S+)[ \t]*$/
const TRAILING_PUNCTUATION = /^[.,;:!?)\]]+/

function citeNode(number: number, lead: string, trail: string, source: string): RootContent {
  const cite = { type: 'element' as const, tagName: CITE_TAG, properties: { dataNumber: String(number) }, children: [{ type: 'text' as const, value: String(number) }] }
  return {
    type: 'text',
    value: source,
    data: {
      hName: 'span',
      hProperties: { className: ['whitespace-nowrap'] },
      hChildren: [...(lead ? [{ type: 'text' as const, value: lead }] : []), cite, ...(trail ? [{ type: 'text' as const, value: trail }] : [])],
    },
  }
}

function marked(text: Text, numbers: ReadonlySet<number>): RootContent[] | null {
  const parts: RootContent[] = []
  const value = text.value
  let at = 0
  let changed = false
  for (const match of value.matchAll(MARKS)) {
    const start = match.index ?? 0
    if (start < at) continue
    const number = match[1] ? Number(match[1]) : undefined
    if (number !== undefined && !numbers.has(number)) continue
    const before = value.slice(at, start)
    const end = start + match[0].length
    if (number === undefined) {
      if (before) parts.push({ type: 'text', value: before })
      parts.push({ type: 'text', value: match[0], data: { hName: UNVERIFIED_TAG, hProperties: { dataKind: PLAIN_TO_UNVERIFIED[match[2] ?? ''] }, hChildren: [] } })
      at = end
    } else {
      const word = before.match(LAST_WORD)
      const head = word ? before.slice(0, word.index) : before
      const lead = word?.[1] ?? ''
      const trail = value.slice(end).match(TRAILING_PUNCTUATION)?.[0] ?? ''
      if (head) parts.push({ type: 'text', value: head })
      parts.push(citeNode(number, lead, trail, value.slice(start, end + trail.length)))
      at = end + trail.length
    }
    changed = true
  }
  if (!changed) return null
  if (at < value.length) parts.push({ type: 'text', value: value.slice(at) })
  return parts
}

type Parent = Extract<Root | RootContent, { children: unknown }>

function walk(node: Parent, numbers: ReadonlySet<number>): void {
  const children: RootContent[] = []
  for (const child of node.children as RootContent[]) {
    if (child.type === 'text') {
      children.push(...(marked(child, numbers) ?? [child]))
      continue
    }
    if (child.type !== 'link' && 'children' in child) walk(child as Parent, numbers)
    children.push(child)
  }
  ;(node as { children: RootContent[] }).children = children
}

export function remarkAnswerMarks(numbers: ReadonlySet<number>) {
  return () => (tree: Root) => walk(tree, numbers)
}
