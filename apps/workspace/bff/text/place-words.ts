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

const inPlainWords = (marked: string): string => markdownInWords(marked).replace(NUMBERED_SOURCE, '')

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

const ROW_NAMING_PLACES = new RegExp(String.raw`^[ \t]*\|(.*${CLOSES}[^|]*)(?<!\\)\|(.*[^\s|].*)$`)

/** A table row says of its place what stands in the cells after it; the place's own name comes along where both fit. */
function rowInWords(row: string): { letters: ReadonlySet<string>; words: string } | null {
  const [, naming, saying] = ROW_NAMING_PLACES.exec(row) ?? []
  if (!saying) return null
  const letters = new Set(Array.from(naming.matchAll(STOOD), (match) => match[1]))
  const said = clauseInWords(inPlainWords(`|${saying}`).split(SENTENCE_END)[0], letters)
  const name = letters.size === 1 ? clauseInWords(inPlainWords(naming), letters) : ''
  const both = `${name} · ${said}`
  return { letters, words: name && both.length <= MAX_PLACE_WORDS && !said.endsWith('…') ? both : said }
}

/** The answer's lines in words, with each table row that names places told by itself. */
function inPlainLines(marked: string): Array<string | NonNullable<ReturnType<typeof rowInWords>>> {
  const rows = marked.split('\n').map(rowInWords)
  if (!rows.some(Boolean)) return inPlainWords(marked).split('\n')
  const lines: Array<string | NonNullable<(typeof rows)[number]>> = []
  let prose: string[] = []
  const close = (): void => {
    lines.push(...inPlainWords(prose.join('\n')).split('\n'))
    prose = []
  }
  marked.split('\n').forEach((line, index) => {
    const row = rows[index]
    if (!row) return void prose.push(line)
    close()
    lines.push(row)
  })
  close()
  return lines
}

/** What an answer says where it first names each lettered place: that sentence, without the letter unless it names several. */
export function placeWords(answer: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>()
  if (!answer.includes(`:${PLACE_DIRECTIVE}[`)) return found
  const marked = withoutCitations(answer).replace(PLACE, (_, label: string) => {
    const letter = placeLetter(label)
    return letter ? `${OPENS}${letter}${CLOSES}` : label
  })
  const keep = (letters: ReadonlySet<string>, words: string): void => {
    for (const letter of letters) if (words && !found.has(letter)) found.set(letter, words)
  }
  for (const line of inPlainLines(marked)) {
    if (typeof line !== 'string') {
      keep(line.letters, line.words)
      continue
    }
    for (const clause of line.split(SENTENCE_END)) {
      const named = new Set(Array.from(clause.matchAll(STOOD), (match) => match[1]))
      if (named.size > 0) keep(named, clauseInWords(clause, named))
    }
  }
  return found
}
