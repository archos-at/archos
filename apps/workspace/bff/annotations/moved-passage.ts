import { bestPlace, passageFinder, quoteOf, type PassagePlace, type TextSpan } from './find-passage'
import { MAX_PASSAGE_CHARS, type Passage } from './passage-wire'
import { alignWords, NO_PARTNER, type Word, type WordAlignment } from './word-alignment'

interface WordRange {
  readonly first: number
  readonly last: number
}

const LEADING_SIGNS = /^[^\p{L}\p{N}\s]+/u
const TRAILING_SIGNS = /[^\p{L}\p{N}\s]+$/u
const SIGNS_READ = 8

function wordsUnder(words: readonly Word[], span: TextSpan): WordRange {
  const first = words.findIndex((word) => word.end > span.start)
  const next = words.findIndex((word) => word.start >= span.end)
  return { first, last: (next === -1 ? words.length : next) - 1 }
}

const signsBefore = (text: string, at: number): number => TRAILING_SIGNS.exec(text.slice(Math.max(0, at - SIGNS_READ), at))?.[0].length ?? 0
const signsAfter = (text: string, at: number): number => LEADING_SIGNS.exec(text.slice(at, at + SIGNS_READ))?.[0].length ?? 0

function withItsSigns(text: string, { start, end }: TextSpan, { exact }: Passage): TextSpan {
  const leading = LEADING_SIGNS.exec(exact)?.[0]
  const trailing = TRAILING_SIGNS.exec(exact)?.[0]
  return {
    start: start - (!leading ? 0 : text.endsWith(leading, start) ? leading.length : signsBefore(text, start)),
    end: end + (!trailing ? 0 : text.startsWith(trailing, end) ? trailing.length : signsAfter(text, end)),
  }
}

const stillQuoted = (passage: Passage, text: string, span: TextSpan): Passage => ({ ...quoteOf(text, withItsSigns(text, span, passage)), exact: passage.exact })

function whereItStayed({ before, after, inAfter }: WordAlignment, was: TextSpan, { first, last }: WordRange): TextSpan | null {
  const start = inAfter[first]
  if (start === NO_PARTNER) return null
  for (let at = first; at <= last; at += 1) if (inAfter[at] !== start + at - first) return null
  return {
    start: after[start].start + Math.max(0, was.start - before[first].start),
    end: after[start + last - first].end - Math.max(0, before[last].end - was.end),
  }
}

function whereItMoved({ after, inBefore }: WordAlignment, { first, last }: WordRange, places: readonly PassagePlace[]): TextSpan | null {
  const isFree = ({ span }: PassagePlace): boolean => {
    const under = wordsUnder(after, span)
    return inBefore.slice(under.first, under.last + 1).some((partner) => partner === NO_PARTNER || (partner >= first && partner <= last))
  }
  return bestPlace(places.filter(isFree))
}

function whatReplacedIt(alignment: WordAlignment, texts: { before: string; after: string }, was: TextSpan, { first, last }: WordRange): WordRange | null {
  const { before, after, inAfter } = alignment
  const isKept = (at: number): boolean => inAfter[at] !== NO_PARTNER
  const kept = Array.from({ length: last - first + 1 }, (_, index) => first + index).filter(isKept)
  const firstKept = kept[0]
  const lastKept = kept[kept.length - 1]
  const left = inAfter.slice(0, first).findLast((partner) => partner !== NO_PARTNER) ?? NO_PARTNER
  const right = inAfter.slice(last + 1).find((partner) => partner !== NO_PARTNER) ?? after.length
  let from = isKept(first) ? inAfter[first] : left + 1
  let to = isKept(last) ? inAfter[last] : right - 1
  const breaksBlock = (text: string, one: Word, next: Word): boolean => text.slice(one.end, next.start).includes('\n')
  if (firstKept !== undefined && !texts.before.slice(was.start, before[firstKept].start).includes('\n')) {
    for (let at = inAfter[firstKept]; at > from; at -= 1) if (breaksBlock(texts.after, after[at - 1], after[at])) from = at
  }
  if (lastKept !== undefined && !texts.before.slice(before[lastKept].end, was.end).includes('\n')) {
    for (let at = inAfter[lastKept]; at < to; at += 1) if (breaksBlock(texts.after, after[at], after[at + 1])) to = at
  }
  return from <= to ? { first: from, last: to } : null
}

function quoteOver(text: string, words: readonly Word[], { first, last }: WordRange, passage: Passage): Passage {
  const { start, end } = withItsSigns(text, { start: words[first].start, end: words[last].end }, passage)
  const within = text.slice(start, Math.min(end, start + MAX_PASSAGE_CHARS)).trimEnd()
  return quoteOf(text, { start, end: start + within.length })
}

export function passageFollower(before: string, after: string): (passage: Passage) => Passage | null {
  const placesBefore = passageFinder(before)
  const placesAfter = passageFinder(after)
  let aligned: WordAlignment | null | undefined
  const alignment = (): WordAlignment | null => (aligned === undefined ? (aligned = alignWords(before, after)) : aligned)

  return (passage) => {
    const was = bestPlace(placesBefore(passage))
    const places = placesAfter(passage)
    const words = was && alignment()
    if (!was || !words) {
      const stands = bestPlace(places)
      return stands && stillQuoted(passage, after, stands)
    }
    const marked = wordsUnder(words.before, was)
    const stands = whereItStayed(words, was, marked) ?? whereItMoved(words, marked, places)
    if (stands) return stillQuoted(passage, after, stands)
    const replaced = whatReplacedIt(words, { before, after }, was, marked)
    return replaced && quoteOver(after, words.after, replaced, passage)
  }
}

export const movedPassage = (before: string, after: string, passage: Passage): Passage | null => passageFollower(before, after)(passage)
