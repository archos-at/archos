import type { Properties } from 'hast'
import type { Data, Nodes, Paragraph, Parent, Root, RootContent, Text } from 'mdast'
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive'
import {
  ENERGY_CLASS_DIRECTIVE,
  PLACE_DIRECTIVE,
  PROJECT_DIRECTIVE,
  energyClass,
  isDirectiveBlock,
  isDirectiveMarker,
  isProjectKey,
  placeLetter,
} from '@/lib/text/answer-directives'
import {
  CALLOUT_DIRECTIVE,
  COLUMNS_DIRECTIVE,
  COLUMN_DIRECTIVE,
  CONTENTS_DIRECTIVE,
  MAX_COLUMNS,
  OPEN_POINTS_DIRECTIVE,
  PERSON_DIRECTIVE,
  calloutTone,
  isCardDirective,
} from '@/lib/text/page-directives'
import { CITE_DIRECTIVE, citationOf, type PageCitation } from '@/lib/text/page-citations'
import { pageIconIn } from '@/lib/pages/page-icon'

type Directive = ContainerDirective | LeafDirective | TextDirective

interface FileLike {
  value?: unknown
}

export const ANSWER_BLOCK_TAG = 'answer-block'
export const ANSWER_BLOCK_LABEL_TAG = 'answer-block-label'
export const ANSWER_MARKER_TAG = 'answer-marker'
export const ANSWER_ENERGY_TAG = 'answer-energy'
export const ANSWER_PROJECT_TAG = 'answer-project'
export const ANSWER_PLACE_TAG = 'answer-place'
export const CALLOUT_TAG = 'page-callout'
export const COLUMNS_TAG = 'page-columns'
export const COLUMN_TAG = 'page-column'
export const UNTITLED_CARD_TAG = 'page-untitled-card'

const isDirective = (node: Nodes): node is Directive =>
  node.type === 'containerDirective' || node.type === 'leafDirective' || node.type === 'textDirective'

function sourceOf(node: Directive, source: string): string {
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (source && start !== undefined && end !== undefined) return source.slice(start, end)
  const label = node.children.map((child) => ('value' in child ? String(child.value) : '')).join('')
  return `:${node.name}${label ? `[${label}]` : ''}`
}

const setElement = (node: { data?: Data }, tagName: string, properties: Properties) => {
  node.data = { ...node.data, hName: tagName, hProperties: properties }
}

const plainText = (nodes: readonly Nodes[], source: string): string =>
  nodes
    .map((node) => {
      if (isDirective(node)) return sourceOf(node, source)
      return 'value' in node ? node.value : 'children' in node ? plainText(node.children, source) : ''
    })
    .join('')

const paragraph = (value: string): Paragraph => ({ type: 'paragraph', children: [{ type: 'text', value }] })

function leafContent(node: LeafDirective, source: string): RootContent[] {
  const label = plainText(node.children, source).trim()
  const { href, project } = node.attributes ?? {}
  if (isCardDirective(node.name) && href) {
    const title: Text = { type: 'text', value: label }
    if (!label) setElement(title, UNTITLED_CARD_TAG, { dataCard: node.name })
    return [{ type: 'paragraph', children: [{ type: 'link', url: href, children: [title] }] }]
  }
  if (node.name === CONTENTS_DIRECTIVE && !label) return []
  if (node.name === OPEN_POINTS_DIRECTIVE && (label || project)) return label ? [paragraph(label)] : []
  return [paragraph(sourceOf(node, source))]
}

const isColumn = (node: Nodes): node is ContainerDirective => node.type === 'containerDirective' && node.name === COLUMN_DIRECTIVE

function layoutElement(node: ContainerDirective): boolean {
  if (node.name === CALLOUT_DIRECTIVE) {
    setElement(node, CALLOUT_TAG, { dataTone: calloutTone(node.attributes?.tone), dataIcon: pageIconIn(node.attributes?.icon) ?? undefined })
    return true
  }
  const count = node.children.length
  if (node.name === COLUMNS_DIRECTIVE && count >= 2 && count <= MAX_COLUMNS && node.children.every(isColumn)) {
    setElement(node, COLUMNS_TAG, { dataCount: String(count) })
    for (const column of node.children) setElement(column, COLUMN_TAG, {})
    return true
  }
  return node.data?.hName === COLUMN_TAG
}

function citationInWords({ label, url }: PageCitation): RootContent[] {
  if (url === null) return [{ type: 'text', value: ` (${label})` }]
  const link: RootContent = { type: 'link', url, children: [{ type: 'text', value: label }] }
  return [{ type: 'text', value: ' (' }, link, { type: 'text', value: ')' }]
}

function transform(node: Directive, source: string): RootContent[] {
  if (node.type === 'textDirective') {
    if (isDirectiveMarker(node.name) && node.children.length === 0) {
      setElement(node, ANSWER_MARKER_TAG, { dataMarker: node.name })
      return [node]
    }
    const label = node.children.map((child) => ('value' in child ? String(child.value) : '')).join('')
    if (node.name === PROJECT_DIRECTIVE && label.trim()) {
      const key = label.trim()
      if (!isProjectKey(key)) return [{ type: 'text', value: key } satisfies Text]
      setElement(node, ANSWER_PROJECT_TAG, { dataKey: key })
      node.children = [{ type: 'text', value: key }]
      return [node]
    }
    const person = node.name === PERSON_DIRECTIVE && node.attributes?.user ? plainText(node.children, source).trim() : ''
    if (person) return [{ type: 'text', value: `@${person}` } satisfies Text]
    const citation = node.name === CITE_DIRECTIVE ? citationOf(plainText(node.children, source), node.attributes ?? {}) : null
    if (citation) return citationInWords(citation)
    const letter = node.name === PLACE_DIRECTIVE ? placeLetter(label) : null
    if (letter) {
      setElement(node, ANSWER_PLACE_TAG, { dataLetter: letter })
      node.children = [{ type: 'text', value: letter }]
      return [node]
    }
    const rating = node.name === ENERGY_CLASS_DIRECTIVE ? energyClass(label) : null
    if (rating) {
      setElement(node, ANSWER_ENERGY_TAG, { dataClass: rating })
      node.children = [{ type: 'text', value: rating }]
      return [node]
    }
    return [{ type: 'text', value: sourceOf(node, source) } satisfies Text]
  }
  if (node.type === 'leafDirective') return leafContent(node, source)
  if (layoutElement(node)) return [node]
  if (!isDirectiveBlock(node.name)) {
    return node.children as RootContent[]
  }
  const by = node.attributes?.by
  setElement(node, ANSWER_BLOCK_TAG, { dataBlock: node.name, dataBy: by && isProjectKey(by) ? by : undefined })
  const first = node.children[0]
  if (first && first.type === 'paragraph' && (first.data as { directiveLabel?: boolean } | undefined)?.directiveLabel) {
    setElement(first, ANSWER_BLOCK_LABEL_TAG, {})
  }
  return [node]
}

const MAX_PLACE_NAME = 48
const WORD_END = /[\p{L}\p{N}]$/u

const nameGivenTo = (node: RootContent): string => {
  const name = node.type === 'textDirective' && node.data?.hName === ANSWER_PLACE_TAG ? (node.attributes?.name ?? '').trim() : ''
  return name.length <= MAX_PLACE_NAME ? name : ''
}

/** The sentence's own words for a place, taken off its end where they are the name the place gives itself. */
function takeName(sentence: RootContent[], name: string): string | null {
  const last = sentence.at(-1)
  if (last?.type !== 'text') return null
  const said = last.value.trimEnd()
  const emphasised = sentence.at(-2)
  if (said === '' && (emphasised?.type === 'strong' || emphasised?.type === 'emphasis')) {
    const words = plainText(emphasised.children, '')
    if (words.toLowerCase() !== name.toLowerCase()) return null
    sentence.splice(-2)
    return words
  }
  const before = said.slice(0, -name.length)
  const words = said.slice(before.length)
  if (words.toLowerCase() !== name.toLowerCase() || WORD_END.test(before)) return null
  sentence[sentence.length - 1] = { type: 'text', value: before }
  return words
}

function joinName(sentence: RootContent[], place: RootContent): void {
  const name = nameGivenTo(place)
  const words = name ? takeName(sentence, name) : null
  if (words) place.data = { ...place.data, hProperties: { ...place.data?.hProperties, dataName: words } }
}

function visit(parent: Parent, source: string): void {
  const next: RootContent[] = []
  let changed = false
  for (const child of parent.children as RootContent[]) {
    if (isDirective(child)) {
      const replaced = transform(child, source)
      changed = true
      for (const node of replaced) {
        if ('children' in node) visit(node as Parent, source)
        joinName(next, node)
        next.push(node)
      }
      continue
    }
    if ('children' in child) visit(child as Parent, source)
    next.push(child)
  }
  if (changed) parent.children = mergeText(next) as Parent['children']
}

function mergeText(nodes: RootContent[]): RootContent[] {
  const out: RootContent[] = []
  for (const node of nodes) {
    const last = out[out.length - 1]
    if (node.type === 'text' && last?.type === 'text') {
      out[out.length - 1] = { type: 'text', value: last.value + node.value }
      continue
    }
    out.push(node)
  }
  return out
}

export function remarkAnswerDirectives() {
  return (tree: Root, file: FileLike) => {
    visit(tree, typeof file.value === 'string' ? file.value : '')
  }
}
