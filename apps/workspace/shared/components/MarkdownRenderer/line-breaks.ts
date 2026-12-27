import type { PhrasingContent, Root, RootContent, Text } from 'mdast'
import { withLineBreaks } from '@/lib/text/line-break-tags'

const linesOf = (node: Text): PhrasingContent[] =>
  node.value
    .split(/\r?\n/)
    .flatMap((line, index): PhrasingContent[] => [
      ...(index > 0 ? [{ type: 'break' as const }] : []),
      ...(line ? [{ type: 'text' as const, value: line }] : []),
    ])

function breakLinesIn(parent: { children: RootContent[] }): void {
  parent.children = parent.children.flatMap((child): RootContent[] => {
    if (child.type === 'text') return child.value.includes('\n') ? linesOf(child) : [child]
    if ('children' in child) breakLinesIn(child as { children: RootContent[] })
    return [child]
  })
}

export const remarkLineBreaks = () => (tree: Root) => void withLineBreaks(tree)

export const remarkKeepLineBreaks = () => (tree: Root) => breakLinesIn(tree)
