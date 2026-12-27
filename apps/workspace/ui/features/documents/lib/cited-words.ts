import type { Nodes } from 'mdast'
import { parseMarkdown, plainTextOf } from '../pages/lib/page-syntax'
import { findPassage, type TextSpan } from './passage-anchor'

const TELLING_LETTERS = 12
const TELLING_WORDS = 4
const CLOSE = 400
const BLOCKS_OF_TEXT = new Set(['paragraph', 'heading', 'tableCell', 'code', 'html', 'math', 'leafDirective', 'textDirective'])
const SENTENCES = /[^.!?\n]+[.!?]*/g

const lettersIn = (text: string): number => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0

function blocksOf(node: Nodes): string[] {
  if (BLOCKS_OF_TEXT.has(node.type) || !('children' in node)) return [plainTextOf(node)]
  return node.children.flatMap(blocksOf)
}

const wordsAt = (text: string, exact: string, from = 0): TextSpan | null => {
  const found = findPassage(text.slice(from), { exact, prefix: '', suffix: '' })
  return found && { start: found.start + from, end: found.end + from }
}

function runOf(text: string, pieces: readonly string[]): TextSpan | null {
  let best: { span: TextSpan; letters: number } | null = null
  pieces.forEach((piece, index) => {
    const start = wordsAt(text, piece)
    if (!start) return
    const span = { ...start }
    let letters = lettersIn(piece)
    for (const next of pieces.slice(index + 1)) {
      const found = wordsAt(text, next, span.end)
      if (!found || found.start - span.end > CLOSE) continue
      span.end = found.end
      letters += lettersIn(next)
    }
    if (!best || letters > best.letters) best = { span, letters }
  })
  return (best as { span: TextSpan } | null)?.span ?? null
}

export function findCitedWords(text: string, snippet: string): TextSpan | null {
  const whole = wordsAt(text, snippet)
  if (whole) return whole
  const blocks = blocksOf(parseMarkdown(snippet)).filter((block) => lettersIn(block) > 0)
  const joined = wordsAt(text, blocks.join(' '))
  if (joined) return joined
  const telling = blocks.filter((block) => lettersIn(block) >= TELLING_LETTERS)
  const sentences = blocks.flatMap((block) => block.match(SENTENCES) ?? []).filter((sentence) => sentence.trim().split(/\s+/).length >= TELLING_WORDS)
  return runOf(text, telling) ?? runOf(text, sentences)
}
