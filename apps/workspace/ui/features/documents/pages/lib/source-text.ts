import type { Code, RootContent } from 'mdast'
import type { Math as Formula } from 'mdast-util-math'
import { parseMarkdown, writeMarkdown } from './page-syntax'

export interface SourceText {
  readonly text: string
  readonly around: (text: string) => string
}

const FENCED = /^\s*([`~$])\1[\s\S]*\n\s*\1{2,}\s*$/
const LATEX_DISPLAY = /^\\\[([\s\S]*)\\\]$/

const onlyBlockOf = (markdown: string): RootContent | null => {
  const { children } = parseMarkdown(markdown)
  return children.length === 1 ? (children[0] ?? null) : null
}

function diagramIn(text: string, { lang }: Code): string {
  const block = FENCED.test(text) ? onlyBlockOf(text.trim()) : null
  return block?.type === 'code' && (!block.lang || block.lang === lang) ? block.value : text
}

function formulaIn(text: string): string {
  const latex = LATEX_DISPLAY.exec(text.trim())
  if (latex) return (latex[1] ?? '').trim()
  const block = text.trim().startsWith('$') ? onlyBlockOf(text.trim()) : null
  if (block?.type === 'math') return FENCED.test(text) ? block.value : text
  const inline = block?.type === 'paragraph' && block.children.length === 1 ? block.children[0] : null
  return inline?.type === 'inlineMath' ? inline.value : text
}

/** The words of a diagram or a formula, and the Markdown that holds other words the same way whatever stands in them. */
export function sourceTextOf(markdown: string): SourceText {
  const block = onlyBlockOf(markdown)
  if (block?.type === 'code') return { text: block.value, around: (text) => writeMarkdown({ ...block, value: diagramIn(text, block) }) }
  if (block?.type === 'math') return { text: block.value, around: (text) => writeMarkdown({ ...(block as Formula), value: formulaIn(text) }) }
  return { text: markdown, around: (text) => text }
}
