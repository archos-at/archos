import type { Node as PageNode } from '@tiptap/pm/model'

export interface Place {
  readonly node: PageNode
  readonly at: number
  readonly parent: Place | null
  readonly children: readonly Place[]
}

export function placesOf(node: PageNode, at = -1, parent: Place | null = null): Place {
  const children: Place[] = []
  const place: Place = { node, at, parent, children }
  if (!node.isTextblock) node.forEach((child, offset) => void children.push(placesOf(child, at + 1 + offset, place)))
  return place
}

const KIN: Readonly<Record<string, string>> = {
  paragraph: 'line',
  heading: 'line',
  toggleSummary: 'line',
  bulletList: 'list',
  orderedList: 'list',
  taskList: 'list',
  listItem: 'item',
  taskItem: 'item',
  tableHeader: 'cell',
  tableCell: 'cell',
}
const NAMED_BY = ['src', 'href', 'project', 'kind'] as const

export function kinOf({ type, attrs }: PageNode): string {
  const kin = KIN[type.name]
  if (kin) return kin
  const name = NAMED_BY.find((attribute) => typeof attrs[attribute] === 'string')
  return name ? `${type.name} ${String(attrs[name])}` : type.name
}

const keys = new WeakMap<PageNode, string>()
export function keyOf(node: PageNode): string {
  const known = keys.get(node)
  if (known !== undefined) return known
  const key = JSON.stringify(node.toJSON())
  keys.set(node, key)
  return key
}

const WORD = String.raw`[\p{L}\p{N}\p{M}_]+(?:[.,:/'’@&=?%#+-][\p{L}\p{N}\p{M}_]+)*`
const EMOJI = String.raw`\p{RI}\p{RI}|\p{Extended_Pictographic}(?:\uFE0F|\p{EMod}|\u200D\p{Extended_Pictographic})*`
const WORDS = new RegExp(WORD, 'gu')
export const TOKENS = new RegExp(`${WORD}|${EMOJI}|[\\s\\S]`, 'gu')
export const isWord = (token: string): boolean => /^[\p{L}\p{N}\p{M}_]/u.test(token)

const spelled = ({ attrs }: PageNode): string => ` ${Object.values(attrs).filter((value) => typeof value === 'string').join(' ')} `
export const spokenBy = (node: PageNode): string => (node.isLeaf ? spelled(node) : node.textBetween(0, node.content.size, ' ', spelled))

export type Words = ReadonlyMap<string, number>
export function wordsIn(text: string): Words {
  const words = new Map<string, number>()
  for (const [word] of text.matchAll(WORDS)) words.set(word, (words.get(word) ?? 0) + 1)
  return words
}

const known = new WeakMap<PageNode, Words>()
export function wordsOf(node: PageNode): Words {
  const words = known.get(node) ?? wordsIn(spokenBy(node))
  known.set(node, words)
  return words
}

const countOf = (words: Words): number => [...words.values()].reduce((sum, count) => sum + count, 0)

export function sharedPart(one: Words, other: Words): number {
  const shared = [...one].reduce((sum, [word, count]) => sum + Math.min(count, other.get(word) ?? 0), 0)
  return shared / Math.max(1, Math.min(countOf(one), countOf(other)))
}

export const isEmpty = (node: PageNode): boolean => spokenBy(node).trim() === '' && (node.isTextblock || !node.isLeaf)
