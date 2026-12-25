export type Both<T> = readonly [T, T]
export type Side = 0 | 1
export const SIDES = [0, 1] as const
export const otherThan = (side: Side): Side => (side === 0 ? 1 : 0)
export const only = <T>(side: Side, item: T): Both<T | null> => (side === 0 ? [item, null] : [null, item])
export const both = <U>(make: (side: Side) => U): Both<U> => [make(0), make(1)]

export function settled<T>(base: T | undefined, [one, other]: Both<T | undefined>, isSame: (a: T | undefined, b: T | undefined) => boolean): T | undefined {
  if (isSame(other, base)) return one
  return isSame(one, base) ? other : one
}

export interface Step<B, T> {
  readonly base: B | null
  readonly now: Both<T | null>
}

export interface Sequence<T> {
  readonly stays: Both<(item: T) => number | null>
  readonly shared: (one: readonly T[], other: readonly T[]) => readonly (readonly [number, number])[]
  readonly isBlank: (item: T) => boolean
  readonly rank?: (item: T) => number | null
}

function laneOf<T>(count: number, now: readonly T[], stays: (item: T) => number | null): { here: (T | null)[]; gaps: T[][] } {
  const here = Array<T | null>(count).fill(null)
  const gaps = Array.from({ length: count + 1 }, (): T[] => [])
  let gap = 0
  for (const item of now) {
    const at = stays(item)
    if (at === null) gaps[gap]?.push(item)
    else {
      here[at] = item
      gap = at + 1
    }
  }
  return { here, gaps }
}

function together<T>(one: readonly T[], other: readonly T[], pairs: readonly (readonly [number, number])[], isBlank: (item: T) => boolean): Both<T | null>[] {
  const merged: Both<T | null>[] = []
  let [a, b] = [0, 0]
  for (const [nextA, nextB] of [...pairs, [one.length, other.length] as const]) {
    const [ones, others] = [one.slice(a, nextA), other.slice(b, nextB)]
    const isOneBlank = ones.every(isBlank) && !others.every(isBlank)
    const [first, second] = [ones.map((item) => only(0, item)), others.map((item) => only(1, item))]
    merged.push(...(isOneBlank ? [...second, ...first] : [...first, ...second]))
    if (nextA < one.length && nextB < other.length) merged.push([one[nextA] as T, other[nextB] as T])
    a = nextA + 1
    b = nextB + 1
  }
  return merged
}

function byRank<T>(now: Both<readonly T[]>, rank: (item: T) => number | null): { ranked: Both<T | null>[]; left: Both<readonly T[]> } {
  const ends = both((side) => {
    const end = now[side].findIndex((item) => rank(item) === null)
    return end < 0 ? now[side].length : end
  })
  const at = both((side) => new Map(now[side].slice(0, ends[side]).map((item) => [rank(item) as number, item])))
  const ranks = [...new Set([...at[0].keys(), ...at[1].keys()])].toSorted((one, other) => one - other)
  return { ranked: ranks.map((place) => both((side) => at[side].get(place) ?? null)), left: both((side) => now[side].slice(ends[side])) }
}

export function inOrder<B, T>(base: readonly B[], now: Both<readonly T[]>, { stays, shared, isBlank, rank = () => null }: Sequence<T>): Step<B, T>[] {
  const lanes = both((side) => laneOf(base.length, now[side], stays[side]))
  const sharedIn = (one: readonly T[], other: readonly T[]): Both<T | null>[] => together(one, other, one.length > 0 && other.length > 0 ? shared(one, other) : [], isBlank)
  return Array.from({ length: base.length + 1 }, (_, at): Step<B, T>[] => {
    const { ranked, left } = byRank(both((side) => lanes[side].gaps[at] ?? []), rank)
    const added = [...ranked, ...sharedIn(left[0], left[1])]
    const steps = added.map((items): Step<B, T> => ({ base: null, now: items }))
    return at === base.length ? steps : [...steps, { base: base[at] as B, now: both((side) => lanes[side].here[at] ?? null) }]
  }).flat()
}
