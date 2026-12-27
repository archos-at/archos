import type { Nodes } from 'mdast'
import { withoutCitations } from '@/lib/text/page-citations'
import { PERSON_DIRECTIVE } from '@/lib/text/page-directives'
import { pageTree } from '@/lib/text/page-tree'

const writtenAs = (node: Nodes, source: string): string => source.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0)

export function wordsIn(node: Nodes, source: string, beforePerson = ''): string {
  const inside = (children: readonly Nodes[]): string => children.map((child) => wordsIn(child, source, beforePerson)).join('')
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'inlineMath':
      return node.value.replace(/\n/g, ' ')
    case 'break':
      return '\n'
    case 'html':
      return node.value
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'textDirective':
      return node.name === PERSON_DIRECTIVE && node.children.length > 0 ? beforePerson + inside(node.children) : writtenAs(node, source)
    default:
      return 'children' in node ? inside(node.children) : writtenAs(node, source)
  }
}

function blocksIn(node: Nodes, source: string): string[] {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'tableCell':
    case 'leafDirective':
      return [wordsIn(node, source)]
    case 'code':
    case 'math':
    case 'html':
      return [node.value]
    default:
      return 'children' in node ? node.children.flatMap((child) => blocksIn(child, source)) : []
  }
}

export function wordsOfMarkdown(markdown: string): string {
  const { source, tree } = pageTree(withoutCitations(markdown))
  return blocksIn(tree, source)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .join('\n')
}
