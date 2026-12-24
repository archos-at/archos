import type { Nodes, Root, RootContent } from 'mdast'

const LINE_BREAK_TAG = /^<br\s*\/?>$/i
const HOLDS_WORDS: ReadonlySet<Nodes['type']> = new Set(['paragraph', 'heading', 'tableCell', 'strong', 'emphasis', 'delete', 'link', 'linkReference'])

export function withLineBreaks<Tree extends Root | RootContent>(node: Tree): Tree {
  if (!('children' in node)) return node
  node.children.forEach((child, at) => {
    const isBreak = child.type === 'html' && HOLDS_WORDS.has(node.type) && LINE_BREAK_TAG.test(child.value)
    if (isBreak) (node.children as RootContent[])[at] = { type: 'break', position: child.position }
    else withLineBreaks(child)
  })
  return node
}
