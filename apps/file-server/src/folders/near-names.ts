import { spellingKey } from './names.ts'

const MOST_SLIPS = 2
const SHORTEST_PART = 3

/** Letters to change, add or leave out until one is the other. */
function slips(one: string, other: string): number {
  let row = Array.from({ length: other.length + 1 }, (_, index) => index)
  for (let at = 1; at <= one.length; at += 1) {
    const next = [at]
    for (let to = 1; to <= other.length; to += 1) {
      next.push(Math.min(row[to]! + 1, next[to - 1]! + 1, row[to - 1]! + (one[at - 1] === other[to - 1] ? 0 : 1)))
    }
    row = next
  }
  return row[other.length]!
}

/** Whether somebody who wrote `written` may have meant `name`: one is part of the other, or a letter or two went wrong. */
export function mayMean(written: string, name: string): boolean {
  const [one, other] = [spellingKey(written).trim(), spellingKey(name).trim()]
  const [short, long] = one.length < other.length ? [one, other] : [other, one]
  if (short.length < SHORTEST_PART) return false
  return long.includes(short) || (long.length - short.length <= MOST_SLIPS && slips(short, long) <= Math.min(MOST_SLIPS, Math.floor(short.length / 3)))
}
