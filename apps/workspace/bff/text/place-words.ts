import { PLACE_DIRECTIVE, placeLetter } from './answer-directives'
import { markdownInWords } from './markdown-words'
import { withoutCitations } from './page-citations'

export const MAX_PLACE_WORDS = 56

const PLACE = new RegExp(String.raw`(?<![\w:\\]):${PLACE_DIRECTIVE}\[([^\]\n]{0,200})\](?:\{[^}\n]{0,300}\})?`, 'g')
const OPENS = '\u0002'
const CLOSES = '\u0003'
const STOOD = new RegExp(`${OPENS}([A-Z])${CLOSES}`, 'g')
const NUMBERED_SOURCE = /[ \t]?\[\d+(?:,[ \t]*\d+)*\](?!\()/g
/** A full stop after a figure's ordinal or a single letter („1. OG“, „z. B.“) ends no sentence. */
const SENTENCE_END = /(?<=[!?]|(?<!(?:^|[\s(.])(?:\d+|\p{L}))\.)\s+(?=\S)|;\s+/u
const EMPTY_BRACKETS = /[ \t]*\([ \t]*\)/g
const LOOSE_EDGES = /^[\s·:,–—-]+|[\s·:,.–—-]+$/g

const shortened = (words: string): string => {
  if (words.length <= MAX_PLACE_WORDS) return words
  const cut = words.slice(0, MAX_PLACE_WORDS)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), MAX_PLACE_WORDS / 2)).replace(LOOSE_EDGES, '')}…`
}

function clauseInWords(clause: string, letters: ReadonlySet<string>): string {
  const alone = letters.size === 1
  return shortened(
    clause
      .replace(STOOD, alone ? '' : '$1')
      .replace(EMPTY_BRACKETS, '')
      .replace(/\s+([,.;:!?)])/g, '$1')
      .replace(/\s+/g, ' ')
      .replace(LOOSE_EDGES, '')
  )
}

/** What an answer says where it first names each lettered place: that sentence, without the letter unless it names several. */
export function placeWords(answer: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>()
  if (!answer.includes(`:${PLACE_DIRECTIVE}[`)) return found
  const marked = withoutCitations(answer).replace(PLACE, (_, label: string) => {
    const letter = placeLetter(label)
    return letter ? `${OPENS}${letter}${CLOSES}` : label
  })
  for (const line of markdownInWords(marked).replace(NUMBERED_SOURCE, '').split('\n')) {
    for (const clause of line.split(SENTENCE_END)) {
      const letters = new Set(Array.from(clause.matchAll(STOOD), (match) => match[1]))
      const words = letters.size > 0 ? clauseInWords(clause, letters) : ''
      for (const letter of letters) if (words && !found.has(letter)) found.set(letter, words)
    }
  }
  return found
}
