import { isUuid } from '@/lib/ids'
import { citationsIn } from '@/lib/text/page-citations'
import type { TextEdit } from './page-wire'

export const EMPTY_PAGE_TEXT = '\n'

export function storedPageText(markdown: string): string {
  return markdown === '' ? EMPTY_PAGE_TEXT : markdown
}

const DOCUMENT_LINK = /\/app\/[^\s()<>"'\]]*[?&]doc=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/gi

export function documentsNamedIn(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(DOCUMENT_LINK)].map((match) => match[1].toLowerCase()))]
}

/** The documents a page rests on or leads to: those it links and those it cites. */
export function documentsLinkedIn(markdown: string): string[] {
  const cited = citationsIn(markdown).flatMap(({ document }) => (document && isUuid(document) ? [document.toLowerCase()] : []))
  return [...new Set([...documentsNamedIn(markdown), ...cited])]
}

export const wholePageText = (markdown: string): string => `${withoutBlankEdges(markdown)}\n`

export function withoutBlankEdges(markdown: string): string {
  return markdown.replace(/^(?:[ \t\r]*\n)+/, '').replace(/[ \t\r\n]+$/, '')
}

function timesIn(text: string, wanted: string): number {
  let times = 0
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) times += 1
  return times
}

export type EditedText = { ok: true; text: string } | { ok: false; reason: 'not_found' } | { ok: false; reason: 'found_more_than_once'; count: number }

export function withEdit(text: string, { oldText, newText, replaceAll = false }: TextEdit): EditedText {
  const count = timesIn(text, oldText)
  if (count === 0) return { ok: false, reason: 'not_found' }
  if (count > 1 && !replaceAll) return { ok: false, reason: 'found_more_than_once', count }
  return { ok: true, text: text.split(oldText).join(newText) }
}

const CLOSE_ENOUGH = 0.6

const folded = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim()

function pairsOf(text: string): Set<string> {
  const letters = folded(text)
  return new Set(Array.from({ length: Math.max(0, letters.length - 1) }, (_, at) => letters.slice(at, at + 2)))
}

export function nearestLine(text: string, wanted: string): string | null {
  const lines = wanted.split('\n').filter((line) => line.trim() !== '')
  const missing = lines.length === 1 ? lines[0] : lines.find((line) => !text.includes(line.trim()))
  if (missing === undefined) return null
  const pairs = pairsOf(missing)
  let nearest: { line: string; shared: number; length: number } | null = null
  for (const line of text.split('\n')) {
    const held = pairsOf(line)
    const shared = [...pairs].filter((pair) => held.has(pair)).length / Math.max(1, pairs.size)
    if (shared < CLOSE_ENOUGH) continue
    if (!nearest || shared > nearest.shared || (shared === nearest.shared && held.size < nearest.length)) nearest = { line: line.trim(), shared, length: held.size }
  }
  return nearest?.line ?? null
}
