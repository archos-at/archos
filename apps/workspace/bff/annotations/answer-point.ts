import { stripDirectives } from '@/lib/text/answer-directives'
import { stripCardMarkers, viewCardLabels } from '@/lib/text/card-markers'

const POINT_CHARS = 600

const plain = (paragraph: string): string =>
  paragraph
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

function clipAtSentence(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, max - 1).trimEnd()}…`
}

const CITATION_MARKER = /(?<![ \t])[ \t]*\[(\d+)\]/g

export const withNamedMarkers = (text: string, named: ReadonlySet<number>): string =>
  text.replace(CITATION_MARKER, (marker, number: string) => (named.has(Number(number)) ? marker : ''))

export function answerPoint(content: string, cards: unknown, named: ReadonlySet<number>): string {
  const prose = stripDirectives(stripCardMarkers(content, viewCardLabels(cards)))
  const lead = prose
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block && !block.startsWith('#') && !block.startsWith('|') && !block.startsWith('```'))
  return lead ? clipAtSentence(plain(withNamedMarkers(lead, named)), POINT_CHARS) : ''
}
