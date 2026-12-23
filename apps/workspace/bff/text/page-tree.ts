import type { Root } from 'mdast'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { PAGE_LIMITS, normalizeDirectiveFences } from './answer-directives'

const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)

export interface PageTree {
  /** The text the positions of `tree` count in. */
  readonly source: string
  readonly tree: Root
}

export function pageTree(markdown: string): PageTree {
  const source = normalizeDirectiveFences(markdown, PAGE_LIMITS)
  return { source, tree: reader.parse(source) }
}
