import { closesCodeFence, openingCodeFence, type CodeFence } from './code-fence'
import { BLOCK_CLOSER, BLOCK_OPENER } from './page-directives'

const COLON_LINE = /^[ \t]*(:{3,})[ \t]*$/

export const MAX_DIRECTIVE_DEPTH = 4
export const MAX_DIRECTIVE_BLOCKS = 64

export interface DirectiveLimits {
  readonly depth: number
  readonly blocks: number
}
const ANSWER_LIMITS: DirectiveLimits = { depth: MAX_DIRECTIVE_DEPTH, blocks: MAX_DIRECTIVE_BLOCKS }
export const PAGE_LIMITS: DirectiveLimits = { depth: 100, blocks: Infinity }

export type FenceEvent = 'open' | 'close' | 'code' | 'stray' | 'unwrapped' | null

export function scanDirectiveFences(lines: readonly string[], limits: DirectiveLimits = ANSWER_LIMITS): FenceEvent[] {
  let fence: CodeFence | null = null
  const stack: boolean[] = []
  let opened = 0
  return lines.map((line): FenceEvent => {
    if (fence) {
      if (closesCodeFence(line, fence)) fence = null
      return 'code'
    }
    const codeFence = openingCodeFence(line)
    if (codeFence) {
      fence = codeFence
      return 'code'
    }
    if (BLOCK_OPENER.test(line)) {
      const kept = stack.filter((unwrapped) => !unwrapped).length
      const unwrapped = kept >= limits.depth || opened >= limits.blocks
      stack.push(unwrapped)
      if (unwrapped) return 'unwrapped'
      opened += 1
      return 'open'
    }
    if (BLOCK_CLOSER.test(line)) {
      if (stack.length === 0) return 'stray'
      return stack.pop() ? 'unwrapped' : 'close'
    }
    return null
  })
}

export function directiveDepths(lines: readonly string[]): number[] {
  let depth = 0
  return scanDirectiveFences(lines).map((event) => {
    const before = depth
    if (event === 'open') depth += 1
    else if (event === 'close') depth -= 1
    return before
  })
}

interface OpenContainer {
  line: number
  colons: number
}

function canonicalOpener(line: string, colons: string): string {
  return line.replace(BLOCK_OPENER, (_m, indent: string, _c, name: string, rest: string) => {
    const trimmed = rest.trim()
    const words = trimmed && !/^[[{]/.test(trimmed) && /^\s/.test(rest) ? `[${trimmed.replace(/[[\]]/g, '')}]` : rest
    return `${indent}${colons}${name}${words}`
  })
}

export function normalizeDirectiveFences(markdown: string, limits: DirectiveLimits = ANSWER_LIMITS): string {
  if (!markdown.includes(':::')) return markdown
  const lines = markdown.split('\n')
  const stack: OpenContainer[] = []
  const pairs: { open: number; close: number | null; colons: number }[] = []
  const dropped: number[] = []
  const events = scanDirectiveFences(lines, limits)
  events.forEach((event, index) => {
    if (event === 'open') {
      stack.push({ line: index, colons: 3 })
      return
    }
    if (event === 'stray' || event === 'unwrapped') {
      dropped.push(index)
      return
    }
    if (event === 'code') {
      const run = COLON_LINE.exec(lines[index])
      const inner = stack[stack.length - 1]
      if (run && inner) inner.colons = Math.max(inner.colons, run[1].length + 1)
      return
    }
    if (event !== 'close') return
    const closed = stack.pop() as OpenContainer
    pairs.push({ open: closed.line, close: index, colons: closed.colons })
    const parent = stack[stack.length - 1]
    if (parent) parent.colons = Math.max(parent.colons, closed.colons + 1)
  })
  for (let at = stack.length - 1; at >= 0; at--) {
    const open = stack[at]
    pairs.push({ open: open.line, close: null, colons: open.colons })
    const parent = stack[at - 1]
    if (parent) parent.colons = Math.max(parent.colons, open.colons + 1)
  }
  let changed = dropped.length > 0
  for (const { open, close, colons } of pairs) {
    const fence = ':'.repeat(colons)
    const opener = canonicalOpener(lines[open], fence)
    const closer = close === null ? null : lines[close].replace(BLOCK_CLOSER, (_m, indent: string) => `${indent}${fence}`)
    if (opener !== lines[open] || (close !== null && closer !== lines[close])) changed = true
    lines[open] = opener
    if (close !== null && closer !== null) lines[close] = closer
  }
  if (!changed) return markdown
  for (const index of dropped) lines[index] = ''
  return lines.join('\n')
}
