import type { JSONContent } from '@tiptap/core'
import { toggleLevel } from '@/lib/text/page-directives'
import { CITATION } from './page-citations'

export const TURN_INTO = [
  'paragraph',
  'heading1',
  'heading2',
  'heading3',
  'bulletList',
  'orderedList',
  'taskList',
  'toggle',
  'quote',
  'callout',
  'code',
] as const
export type TurnInto = (typeof TURN_INTO)[number]

const LISTS = ['bulletList', 'orderedList', 'taskList']
const ITEMS = ['listItem', 'taskItem']
const LINES = ['paragraph', 'heading', 'toggleSummary']
const FRAMES = ['blockquote', 'callout']

const NODE_OF: Record<TurnInto, string> = {
  paragraph: 'paragraph',
  heading1: 'heading',
  heading2: 'heading',
  heading3: 'heading',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  toggle: 'toggle',
  quote: 'blockquote',
  callout: 'callout',
  code: 'codeBlock',
}
const LEVEL_OF: Partial<Record<TurnInto, number>> = { heading1: 1, heading2: 2, heading3: 3 }

const isA = (block: JSONContent | undefined, types: readonly string[]): boolean => types.includes(block?.type ?? '')
const childrenOf = (block: JSONContent): JSONContent[] => block.content ?? []
const withContent = (type: string, content: JSONContent[] | undefined, attrs?: JSONContent['attrs']): JSONContent => ({ type, ...(attrs ? { attrs } : {}), ...(content?.length ? { content } : {}) })
const paragraph = (content?: JSONContent[]): JSONContent => withContent('paragraph', content)
const inlineOf = (text: string): JSONContent[] => (text === '' ? [] : [{ type: 'text', text }])
const isEmptyLine = (block: JSONContent): boolean => block.type === 'paragraph' && childrenOf(block).length === 0

function spoken({ type, text, attrs }: JSONContent): string {
  if (text !== undefined) return text
  if (type === 'hardBreak') return '\n'
  if (type === 'person') return `@${String(attrs?.label ?? '')}`
  if (type === CITATION) return ` [${String(attrs?.label ?? '')}]`
  return String(attrs?.label ?? attrs?.value ?? '')
}
const plain = (block: JSONContent): string => childrenOf(block).map(spoken).join('')

interface Parts {
  readonly line: JSONContent[]
  readonly rest: JSONContent[]
}

function partsOf(block: JSONContent): Parts {
  if (isA(block, LINES)) return { line: childrenOf(block), rest: [] }
  const [first, ...others] = block.type === 'codeBlock' ? plain(block).split('\n').map((text) => paragraph(inlineOf(text))) : childrenOf(block)
  if (!first || !isA(first, LINES)) return { line: [], rest: childrenOf(block) }
  return { line: childrenOf(first), rest: others.every(isEmptyLine) ? [] : others }
}

function unframed(block: JSONContent): JSONContent[] {
  if (isA(block, FRAMES)) return childrenOf(block)
  if (isA(block, LISTS)) return childrenOf(block).flatMap(unframed)
  const { line, rest } = partsOf(block)
  return [paragraph(line), ...rest]
}

function asCode(block: JSONContent): JSONContent[] {
  const blocks: JSONContent[] = []
  let texts: string[] = []
  const close = (): void => {
    if (texts.length > 0) blocks.push(withContent('codeBlock', inlineOf(texts.join('\n'))))
    texts = []
  }
  for (const piece of unframed(block)) {
    if (isA(piece, LINES)) texts.push(plain(piece))
    else {
      close()
      blocks.push(piece)
    }
  }
  close()
  return blocks.some(({ type }) => type === 'codeBlock') ? blocks : [withContent('codeBlock', []), ...blocks]
}

export const isAlready = (block: Pick<JSONContent, 'type' | 'attrs'>, target: TurnInto, holder?: string): boolean =>
  isA(block, ITEMS) ? holder === target : block.type === NODE_OF[target] && (LEVEL_OF[target] === undefined || block.attrs?.level === LEVEL_OF[target])

/** What the block is as another one: its first line changes, everything else in it stays the block it is. */
export function turnBlockInto(block: JSONContent, target: TurnInto): JSONContent[] {
  if (isAlready(block, target)) return [block]
  switch (target) {
    case 'paragraph':
      return unframed(block)
    case 'code':
      return asCode(block)
    case 'quote':
      return [{ type: 'blockquote', content: framed(block) }]
    case 'callout':
      return [{ type: 'callout', attrs: { tone: 'note' }, content: framed(block) }]
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return [asList(isA(block, LISTS) ? childrenOf(block) : [block], target)]
    case 'toggle':
      return isA(block, LISTS) ? childrenOf(block).flatMap((item) => turnBlockInto(item, target)) : [asToggle(block)]
    default:
      return isA(block, LISTS) ? childrenOf(block).flatMap((item) => turnBlockInto(item, target)) : asHeading(block, LEVEL_OF[target] ?? 1)
  }
}

function asHeading(block: JSONContent, level: number): JSONContent[] {
  if (isA(block, FRAMES) && !isA(childrenOf(block)[0], LINES)) return childrenOf(block)
  const { line, rest } = partsOf(block)
  return [withContent('heading', line, { level }), ...rest]
}

function asToggle(block: JSONContent): JSONContent {
  const { line, rest } = partsOf(block)
  const level = block.type === 'heading' ? toggleLevel(block.attrs?.level) : null
  return { type: 'toggle', attrs: { level }, content: [withContent('toggleSummary', line), ...(rest.length > 0 ? rest : [paragraph()])] }
}

const framed = (block: JSONContent): JSONContent[] => (isA(block, [...LISTS, 'codeBlock']) ? [block] : unframed(block))

function asList(blocks: readonly JSONContent[], list: 'bulletList' | 'orderedList' | 'taskList'): JSONContent {
  const isTask = list === 'taskList'
  const items = blocks.flatMap((block) => (block.type === 'codeBlock' ? partsAsLines(block) : [partsOf(block)]))
  return {
    type: list,
    content: items.map(({ line, rest }) => ({ type: isTask ? 'taskItem' : 'listItem', ...(isTask ? { attrs: { checked: false } } : {}), content: [paragraph(line), ...rest] })),
  }
}

const partsAsLines = (block: JSONContent): Parts[] => plain(block).split('\n').map((text) => ({ line: inlineOf(text), rest: [] }))

export const mayTurnInto = (type: string): boolean => [...LINES, ...LISTS, ...ITEMS, ...FRAMES, 'codeBlock', 'toggle'].includes(type)
