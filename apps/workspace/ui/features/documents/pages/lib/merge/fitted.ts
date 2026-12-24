import { Fragment, type Attrs, type Node as PageNode, type NodeType } from '@tiptap/pm/model'
import { lineContent, mergedText, unitsOf } from './line'
import { kinOf } from './places'
import { both, settled, type Both } from './sides'

const isSameValue = (one: unknown, other: unknown): boolean => one === other || JSON.stringify(one) === JSON.stringify(other)
const SAID: ReadonlySet<string> = new Set(['label', 'alt', 'title'])

export function settledKind(base: PageNode, now: Both<PageNode>): { type: NodeType; attrs: Attrs } {
  const type = settled(base.type, [now[0].type, now[1].type], Object.is) ?? base.type
  const valueIn = (node: PageNode, name: string): unknown => (node.type === type ? node.attrs[name] : undefined)
  const attrs = Object.keys(type.spec.attrs ?? {}).flatMap((name): [string, unknown][] => {
    const values = both((side) => valueIn(now[side], name))
    const before = valueIn(base, name)
    const isText = SAID.has(name) && values.every((value) => typeof value === 'string')
    const value = isText ? mergedText(typeof before === 'string' ? before : '', values as unknown as Both<string>, type.schema) : (settled(before, values, isSameValue) ?? values[0] ?? values[1])
    return value === undefined ? [] : [[name, value]]
  })
  return { type, attrs: Object.fromEntries(attrs) }
}

const asLine = (line: PageNode, type: NodeType): PageNode => type.create(null, lineContent(unitsOf(line), type))

export function fitted(type: NodeType, attrs: Attrs | null, nodes: readonly PageNode[]): PageNode {
  const { paragraph } = type.schema.nodes
  const held: PageNode[] = []
  const matchHere = () => type.contentMatch.matchFragment(Fragment.fromArray(held)) ?? type.contentMatch
  for (const node of nodes) {
    const match = matchHere()
    const kin = kinOf(node)
    const fill = match.matchType(node.type) ? Fragment.empty : match.fillBefore(Fragment.from(node))
    const wanted = match.defaultType
    const last = held[held.length - 1]
    if (fill) held.push(...fill.content, node)
    else if (kin === 'item' && wanted) held.push(wanted.create(null, node.content))
    else if (kin === 'line' && wanted?.isTextblock) held.push(asLine(node, wanted))
    else if (kin === 'line' && paragraph && match.matchType(paragraph)) held.push(asLine(node, paragraph))
    else if (kin === 'column' && last) held.splice(-1, 1, last.copy(last.content.append(node.content)))
  }
  const rest = matchHere().fillBefore(Fragment.empty, true)
  return type.create(attrs, Fragment.fromArray([...held, ...(rest?.content ?? [])]))
}
