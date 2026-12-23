import { diffArrays } from 'diff'

export interface Word {
  readonly text: string
  readonly start: number
  readonly end: number
}

export interface WordAlignment {
  readonly before: readonly Word[]
  readonly after: readonly Word[]
  readonly inAfter: readonly number[]
  readonly inBefore: readonly number[]
}

interface Side {
  readonly text: string
  readonly words: readonly Word[]
  readonly partners: number[]
}

export const NO_PARTNER = -1

const MAX_WORDS_CHANGED = 1000
const WORDS = /[\p{L}\p{N}]+/gu
const BLOCK_BREAK = 3
const SENTENCE_BREAK = 2
const CLAUSE_BREAK = 1

const wordsIn = (text: string): Word[] =>
  [...text.matchAll(WORDS)].map((match) => ({ text: match[0].toLowerCase(), start: match.index, end: match.index + match[0].length }))

function breakBefore({ text, words }: Side, at: number): number {
  const previous = words[at - 1]
  const next = words[at]
  if (!previous || !next) return BLOCK_BREAK
  const between = text.slice(previous.end, next.start)
  if (between.includes('\n')) return BLOCK_BREAK
  if (/[.!?:;]\s/.test(between)) return SENTENCE_BREAK
  return /[^\s]/.test(between) ? CLAUSE_BREAK : 0
}

function movePartner(one: Side, other: Side, from: number, to: number): void {
  const partner = one.partners[from]
  one.partners[from] = NO_PARTNER
  one.partners[to] = partner
  other.partners[partner] = to
}

function settleRunsOnBreaks(one: Side, other: Side): void {
  const { words, partners } = one
  const isPaired = (at: number): boolean => at >= 0 && at < words.length && partners[at] !== NO_PARTNER
  const isSame = (a: number, b: number): boolean => words[a].text === words[b].text
  for (let start = 0; start < words.length; start += 1) {
    if (partners[start] !== NO_PARTNER) continue
    let end = start
    while (end < words.length && partners[end] === NO_PARTNER) end += 1
    const partnerBefore = start === 0 ? NO_PARTNER : partners[start - 1]
    const partnerAfter = end === words.length ? other.words.length : partners[end]
    if (partnerBefore + 1 !== partnerAfter) {
      start = end
      continue
    }
    while (isPaired(start - 1) && isSame(start - 1, end - 1)) {
      start -= 1
      end -= 1
      movePartner(one, other, start, end)
    }
    let best = { start, strength: breakBefore(one, start) + breakBefore(one, end) }
    while (isPaired(end) && isSame(start, end)) {
      movePartner(one, other, end, start)
      start += 1
      end += 1
      const strength = breakBefore(one, start) + breakBefore(one, end)
      if (strength > best.strength) best = { start, strength }
    }
    while (start > best.start) {
      start -= 1
      end -= 1
      movePartner(one, other, start, end)
    }
    start = end
  }
}

export function alignWords(before: string, after: string): WordAlignment | null {
  const old = { text: before, words: wordsIn(before), partners: [] as number[] }
  const now = { text: after, words: wordsIn(after), partners: [] as number[] }
  const changes = diffArrays(
    old.words.map((word) => word.text),
    now.words.map((word) => word.text),
    { maxEditLength: MAX_WORDS_CHANGED }
  )
  if (!changes) return null
  for (const { added, removed, count } of changes) {
    for (let word = 0; word < count; word += 1) {
      if (added) now.partners.push(NO_PARTNER)
      else if (removed) old.partners.push(NO_PARTNER)
      else {
        old.partners.push(now.partners.length)
        now.partners.push(old.partners.length - 1)
      }
    }
  }
  settleRunsOnBreaks(old, now)
  settleRunsOnBreaks(now, old)
  return { before: old.words, after: now.words, inAfter: old.partners, inBefore: now.partners }
}
