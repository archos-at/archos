const HOUR = 3_600_000
const DAY = 24 * HOUR
export const ALL_KEPT_MS = 2 * DAY
export const DAILY_KEPT_MS = 30 * DAY

export interface AgedState {
  id: string
  createdAt: Date
}

const slotOf = (createdAt: Date, age: number): string =>
  `${age < DAILY_KEPT_MS ? 'day' : 'week'} ${Math.floor(createdAt.getTime() / (age < DAILY_KEPT_MS ? DAY : 7 * DAY))}`

/** Everything of the last two days stays, then the last state of each day for a month, then the last of each week. The newest always stays. */
export function thinnedOut(states: readonly AgedState[], now: Date): string[] {
  const newestFirst = [...states].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  const taken = new Set<string>()
  return newestFirst.slice(1).flatMap(({ id, createdAt }) => {
    const age = now.getTime() - createdAt.getTime()
    if (age < ALL_KEPT_MS) return []
    const slot = slotOf(createdAt, age)
    if (taken.has(slot)) return [id]
    taken.add(slot)
    return []
  })
}

/** Of one model, the state that was its newest at each of these moments: what went out then was drawn from it. */
export function currentAt(states: readonly AgedState[], moments: readonly Date[]): Set<string> {
  const newestFirst = [...states].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  return new Set(moments.flatMap((moment) => newestFirst.find(({ createdAt }) => createdAt <= moment)?.id ?? []))
}
