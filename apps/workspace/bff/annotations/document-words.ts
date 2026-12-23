import type { Nodes } from 'mdast'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { normalizeDirectiveFences, PAGE_LIMITS } from '@/lib/text/answer-directives'
import { PERSON_DIRECTIVE } from '@/lib/text/page-directives'

const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)
const HTML_BREAK = /^<br\s*\/?>$/i

const writtenAs = (node: Nodes, source: string): string => source.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0)

function wordsIn(node: Nodes, source: string): string {
  const inside = (children: readonly Nodes[]): string => children.map((child) => wordsIn(child, source)).join('')
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'inlineMath':
      return node.value.replace(/\n/g, ' ')
    case 'break':
      return '\n'
    case 'html':
      return HTML_BREAK.test(node.value) ? '\n' : node.value
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'textDirective':
      return node.name === PERSON_DIRECTIVE && node.children.length > 0 ? inside(node.children) : writtenAs(node, source)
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
  const source = normalizeDirectiveFences(markdown, PAGE_LIMITS)
  return blocksIn(reader.parse(source), source)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .join('\n')
}
