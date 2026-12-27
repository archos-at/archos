import { nameKey } from './query-syntax'

const SHORTEST_CORRECTED = 4
const TWO_SLIPS_FROM = 8
const LONGEST_CORRECTED = 40
const MOST_WORDS = 6

const slipsAllowed = (word: string): number => (word.length < SHORTEST_CORRECTED || word.length > LONGEST_CORRECTED ? 0 : word.length < TWO_SLIPS_FROM ? 1 : 2)

const UMLAUT_OF: Record<string, string> = { a: 'ä', o: 'ö', u: 'ü' }

function shortQueryWords(text: string): string[] {
  const words = text.trim().split(/\s+/, MOST_WORDS + 1)
  return words.length > MOST_WORDS ? [] : words
}

export function initialsOf(text: string): string[] {
  const keys = shortQueryWords(text).map(nameKey).filter((key) => slipsAllowed(key) > 0)
  return [...new Set(keys.flatMap((key) => [key[0], UMLAUT_OF[key[0]] ?? key[0]]))]
}

export function slipsToBeginningOf(typed: string, known: string, giveUpPast = Infinity): number {
  let beforeLast: number[] = []
  let last = Array.from({ length: typed.length + 1 }, (_, at) => at)
  let fewest = last[typed.length]
  let closestBefore = 0
  for (let k = 1; k <= known.length; k += 1) {
    const row = [k]
    let closest = k
    for (let t = 1; t <= typed.length; t += 1) {
      const same = typed[t - 1] === known[k - 1]
      row[t] = Math.min(row[t - 1] + 1, last[t] + 1, last[t - 1] + (same ? 0 : 1))
      const swapped = k > 1 && t > 1 && typed[t - 1] === known[k - 2] && typed[t - 2] === known[k - 1]
      if (swapped) row[t] = Math.min(row[t], beforeLast[t - 2] + 1)
      if (row[t] < closest) closest = row[t]
    }
    fewest = Math.min(fewest, row[typed.length])
    if (closest > giveUpPast && closestBefore > giveUpPast) break
    closestBefore = closest
    beforeLast = last
    last = row
  }
  return fewest
}

export function slipsWithin(typed: string, known: string): number | null {
  const allowed = slipsAllowed(typed)
  if (allowed === 0 || known[0] !== typed[0] || known.length < typed.length - allowed) return null
  const slips = slipsToBeginningOf(typed, known, allowed)
  return slips <= allowed ? slips : null
}

export function correctedText(text: string, names: Iterable<string>): string | null {
  const typedWords = shortQueryWords(text)
  if (typedWords.length === 0) return null
  const known = new Map<string, string>()
  for (const word of names) {
    const key = nameKey(word)
    if (key.length >= SHORTEST_CORRECTED && /\p{L}/u.test(key) && !known.has(key)) known.set(key, word)
  }
  let changed = false
  const words = typedWords.map((word) => {
      const typed = nameKey(word)
      if (slipsAllowed(typed) === 0 || typed.includes(' ') || [...known.keys()].some((key) => key.includes(typed))) return word
      const [best] = [...known]
        .flatMap(([key, spelled]) => {
          const slips = slipsWithin(typed, key)
          return slips === null ? [] : [{ key, spelled, slips }]
        })
        .sort((a, b) => a.slips - b.slips || Math.abs(a.key.length - typed.length) - Math.abs(b.key.length - typed.length) || a.key.localeCompare(b.key))
      if (!best) return word
      changed = true
      return best.spelled
    })
  return changed ? words.join(' ') : null
}
