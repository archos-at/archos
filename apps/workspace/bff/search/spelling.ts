import { nameKey } from './query-syntax'

const SHORTEST_CORRECTED = 4
const TWO_SLIPS_FROM = 8

const slipsAllowed = (word: string): number => (word.length < SHORTEST_CORRECTED ? 0 : word.length < TWO_SLIPS_FROM ? 1 : 2)

const UMLAUT_OF: Record<string, string> = { a: 'ä', o: 'ö', u: 'ü' }

export function initialsOf(text: string): string[] {
  const keys = text.trim().split(/\s+/).map(nameKey).filter((key) => slipsAllowed(key) > 0)
  return [...new Set(keys.flatMap((key) => [key[0], UMLAUT_OF[key[0]] ?? key[0]]))]
}

export function slipsToBeginningOf(typed: string, known: string): number {
  let beforeLast: number[] = []
  let last = Array.from({ length: typed.length + 1 }, (_, at) => at)
  let fewest = last[typed.length]
  for (let k = 1; k <= known.length; k += 1) {
    const row = [k]
    for (let t = 1; t <= typed.length; t += 1) {
      const same = typed[t - 1] === known[k - 1]
      row[t] = Math.min(row[t - 1] + 1, last[t] + 1, last[t - 1] + (same ? 0 : 1))
      const swapped = k > 1 && t > 1 && typed[t - 1] === known[k - 2] && typed[t - 2] === known[k - 1]
      if (swapped) row[t] = Math.min(row[t], beforeLast[t - 2] + 1)
    }
    fewest = Math.min(fewest, row[typed.length])
    beforeLast = last
    last = row
  }
  return fewest
}

export function correctedText(text: string, names: Iterable<string>): string | null {
  const known = new Map<string, string>()
  for (const word of names) {
    const key = nameKey(word)
    if (key.length >= SHORTEST_CORRECTED && /\p{L}/u.test(key) && !known.has(key)) known.set(key, word)
  }
  let changed = false
  const words = text
    .trim()
    .split(/\s+/)
    .map((word) => {
      const typed = nameKey(word)
      const allowed = slipsAllowed(typed)
      if (allowed === 0 || typed.includes(' ') || [...known.keys()].some((key) => key.includes(typed))) return word
      const [best] = [...known]
        .filter(([key]) => key[0] === typed[0] && key.length >= typed.length - allowed)
        .map(([key, spelled]) => ({ key, spelled, slips: slipsToBeginningOf(typed, key) }))
        .filter(({ slips }) => slips <= allowed)
        .sort((a, b) => a.slips - b.slips || Math.abs(a.key.length - typed.length) - Math.abs(b.key.length - typed.length) || a.key.localeCompare(b.key))
      if (!best) return word
      changed = true
      return best.spelled
    })
  return changed ? words.join(' ') : null
}
