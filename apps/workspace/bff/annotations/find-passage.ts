import { PASSAGE_CONTEXT_CHARS, type Passage } from './passage-wire'

export interface TextSpan {
  start: number
  end: number
}

export interface PassagePlace {
  span: TextSpan
  neighboursShared: number
}

interface Skeleton {
  letters: string
  at: number[]
}

const LETTER = /[\p{L}\p{N}]/u

/** Only the letters and digits of a text, lower case, each with where it stood: the same words match however the page renders spaces, quotes or Markdown marks. */
function skeletonOf(text: string): Skeleton {
  let letters = ''
  const at: number[] = []
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (!LETTER.test(char)) continue
    const lower = char.toLowerCase()
    letters += lower
    for (let unit = 0; unit < lower.length; unit += 1) at.push(index)
  }
  return { letters, at }
}

export const lettersOf = (text: string): string => skeletonOf(text).letters

function occurrences(haystack: string, needle: string): number[] {
  const found: number[] = []
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + 1)) found.push(index)
  return found
}

function sharedTail(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[a.length - 1 - count] === b[b.length - 1 - count]) count += 1
  return count
}

function sharedHead(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[count] === b[count]) count += 1
  return count
}

export function passageFinder(text: string): (passage: Passage) => PassagePlace[] {
  const page = skeletonOf(text)
  return (passage) => {
    const exact = lettersOf(passage.exact)
    if (!exact) return []
    const before = lettersOf(passage.prefix)
    const after = lettersOf(passage.suffix)
    return occurrences(page.letters, exact).map((at) => ({
      span: { start: page.at[at], end: page.at[at + exact.length - 1] + 1 },
      neighboursShared:
        sharedTail(page.letters.slice(Math.max(0, at - before.length), at), before) +
        sharedHead(page.letters.slice(at + exact.length, at + exact.length + after.length), after),
    }))
  }
}

export const bestPlace = (places: readonly PassagePlace[]): TextSpan | null =>
  places.reduce<PassagePlace | null>((best, place) => (best && best.neighboursShared >= place.neighboursShared ? best : place), null)?.span ?? null

/** Where the quoted words stand in the text; where they stand twice, the place whose neighbours match the quote's best. */
export const findPassage = (text: string, passage: Passage): TextSpan | null => bestPlace(passageFinder(text)(passage))

export function quoteOf(text: string, span: TextSpan): Passage {
  return {
    exact: text.slice(span.start, span.end),
    prefix: text.slice(Math.max(0, span.start - PASSAGE_CONTEXT_CHARS), span.start),
    suffix: text.slice(span.end, span.end + PASSAGE_CONTEXT_CHARS),
  }
}
