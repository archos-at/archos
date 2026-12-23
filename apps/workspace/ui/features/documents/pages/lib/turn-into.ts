import type { JSONContent } from '@tiptap/core'
import { toggleLevel } from './page-elements'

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

const plain = (inline: readonly JSONContent[] = []): string => inline.map((node) => node.text ?? (node.type === 'hardBreak' ? '\n' : String(node.attrs?.label ?? node.attrs?.value ?? ''))).join('')

const inlineOf = (text: string): JSONContent[] => (text === '' ? [] : [{ type: 'text', text }])

function paragraphsOf(block: JSONContent): JSONContent[] {
  if (LINES.includes(block.type ?? '')) return [paragraph(block.content)]
  if (block.type === 'codeBlock') return plain(block.content).split('\n').map((line) => paragraph(inlineOf(line)))
  if (LISTS.includes(block.type ?? '') || ITEMS.includes(block.type ?? '') || ['blockquote', 'callout', 'toggle'].includes(block.type ?? ''))
    return (block.content ?? []).flatMap(paragraphsOf)
  return [block]
}

const paragraph = (content: JSONContent[] | undefined): JSONContent => ({ type: 'paragraph', ...(content?.length ? { content } : {}) })

const itemsOf = (block: JSONContent): JSONContent[][] =>
  LISTS.includes(block.type ?? '') ? (block.content ?? []).map((item) => item.content ?? []) : ITEMS.includes(block.type ?? '') ? [block.content ?? []] : paragraphsOf(block).map((line) => [line])

function startingWithText(blocks: JSONContent[]): JSONContent[] {
  return blocks[0]?.type === 'paragraph' ? blocks : [paragraph(undefined), ...blocks]
}

const heading = (level: number, block: JSONContent): JSONContent[] =>
  paragraphsOf(block).map((line, index) => (index === 0 && line.type === 'paragraph' ? { ...line, type: 'heading', attrs: { level } } : line))

export function turnBlockInto(block: JSONContent, target: TurnInto): JSONContent[] {
  switch (target) {
    case 'paragraph':
      return paragraphsOf(block)
    case 'heading1':
      return heading(1, block)
    case 'heading2':
      return heading(2, block)
    case 'heading3':
      return heading(3, block)
    case 'bulletList':
    case 'orderedList':
      return [{ type: target, content: itemsOf(block).map((content) => ({ type: 'listItem', content: startingWithText(content) })) }]
    case 'taskList':
      return [{ type: target, content: itemsOf(block).map((content) => ({ type: 'taskItem', attrs: { checked: false }, content: startingWithText(content) })) }]
    case 'toggle': {
      const [first, ...rest] = paragraphsOf(block)
      const summary = first?.type === 'paragraph' ? first.content : undefined
      const body = first?.type === 'paragraph' ? rest : [...(first ? [first] : []), ...rest]
      return [{ type: 'toggle', attrs: { level: ['heading', 'toggle'].includes(block.type ?? '') ? toggleLevel(block.attrs?.level) : null }, content: [{ type: 'toggleSummary', ...(summary?.length ? { content: summary } : {}) }, ...(body.length > 0 ? body : [paragraph(undefined)])] }]
    }
    case 'quote':
      return [{ type: 'blockquote', content: contained(block, 'blockquote') }]
    case 'callout':
      return [{ type: 'callout', attrs: { tone: 'note' }, content: contained(block, 'callout') }]
    case 'code': {
      const text = paragraphsOf(block).map((line) => plain(line.content)).join('\n')
      return [{ type: 'codeBlock', content: inlineOf(text) }]
    }
  }
}

function contained(block: JSONContent, into: string): JSONContent[] {
  if (block.type === into) return block.content ?? [paragraph(undefined)]
  if (['blockquote', 'callout'].includes(block.type ?? '')) return block.content ?? [paragraph(undefined)]
  if (LINES.includes(block.type ?? '') || ITEMS.includes(block.type ?? '')) return paragraphsOf(block)
  return [block]
}

export const mayTurnInto = (type: string): boolean => [...LINES, ...LISTS, ...ITEMS, 'codeBlock', 'blockquote', 'callout', 'toggle'].includes(type)
