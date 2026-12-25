import { diffArrays } from 'diff'

export type Pair = readonly [number, number]

const COMPARED_AT_MOST = 40_000
const COMPARED_WITHOUT_ANCHORS = 2_500

export function commonPairs(before: readonly string[], now: readonly string[]): Pair[] {
  const pairs: Pair[] = []
  let [a, b] = [0, 0]
  for (const { added, removed, count } of diffArrays([...before], [...now])) {
    if (!added && !removed) for (let step = 0; step < count; step += 1) pairs.push([a + step, b + step])
    if (!added) a += count
    if (!removed) b += count
  }
  return pairs
}

function closestPairs(before: number, now: number, closeness: (a: number, b: number) => number): Pair[] {
  if (before * now > COMPARED_AT_MOST) return []
  const width = now + 1
  const close = new Float64Array(before * now)
  const best = new Float64Array((before + 1) * width)
  for (let a = before - 1; a >= 0; a -= 1) {
    for (let b = now - 1; b >= 0; b -= 1) {
      const together = closeness(a, b)
      close[a * now + b] = together
      best[a * width + b] = Math.max(best[(a + 1) * width + b] ?? 0, best[a * width + b + 1] ?? 0, together > 0 ? together + (best[(a + 1) * width + b + 1] ?? 0) : 0)
    }
  }
  const pairs: Pair[] = []
  let [a, b] = [0, 0]
  while (a < before && b < now) {
    const here = best[a * width + b] ?? 0
    const together = close[a * now + b] ?? 0
    if (together > 0 && here === together + (best[(a + 1) * width + b + 1] ?? 0)) pairs.push([a++, b++])
    else if (here === best[(a + 1) * width + b]) a += 1
    else b += 1
  }
  return pairs
}

export interface Comparison<T> {
  readonly key: (item: T) => string
  readonly closeness: (before: T, now: T) => number
  readonly weight: (item: T) => number
}

function anchorsIn(before: readonly string[], now: readonly string[]): Pair[] {
  const most = Math.min(before.length, now.length)
  let start = 0
  while (start < most && before[start] === now[start]) start += 1
  let end = 0
  while (end < most - start && before[before.length - 1 - end] === now[now.length - 1 - end]) end += 1
  const [oldEnd, nowEnd] = [before.length - end, now.length - end]
  const between = (oldEnd - start) * (nowEnd - start) > COMPARED_WITHOUT_ANCHORS ? commonPairs(before.slice(start, oldEnd), now.slice(start, nowEnd)) : []
  return [
    ...Array.from({ length: start }, (_, at) => [at, at] as const),
    ...between.map(([a, b]) => [start + a, start + b] as const),
    ...Array.from({ length: end }, (_, at) => [oldEnd + at, nowEnd + at] as const),
  ]
}

export function alignedPairs<T>(before: readonly T[], now: readonly T[], { key, closeness, weight }: Comparison<T>): Pair[] {
  const pairs: Pair[] = []
  const [oldKeys, nowKeys] = [before.map(key), now.map(key)]
  let [a, b] = [0, 0]
  for (const [nextA, nextB] of [...anchorsIn(oldKeys, nowKeys), [before.length, now.length] as const]) {
    const close = closestPairs(nextA - a, nextB - b, (inBefore, inNow) => {
      const [one, other] = [before[a + inBefore] as T, now[b + inNow] as T]
      return (oldKeys[a + inBefore] === nowKeys[b + inNow] ? 1 : closeness(one, other)) * weight(other)
    })
    pairs.push(...close.map(([inBefore, inNow]) => [a + inBefore, b + inNow] as const))
    if (nextA < before.length && nextB < now.length) pairs.push([nextA, nextB])
    a = nextA + 1
    b = nextB + 1
  }
  return pairs
}

export function rewrittenPairs<T>(before: readonly T[], now: readonly T[], pairs: readonly Pair[], canBecome: (before: T, now: T) => boolean): Pair[] {
  const found: Pair[] = []
  let [a, b] = [0, 0]
  for (const [nextA, nextB] of [...pairs, [before.length, now.length] as const]) {
    if (nextA - a === nextB - b) for (let at = 0; at < nextA - a; at += 1) if (canBecome(before[a + at] as T, now[b + at] as T)) found.push([a + at, b + at])
    a = nextA + 1
    b = nextB + 1
  }
  return found
}
