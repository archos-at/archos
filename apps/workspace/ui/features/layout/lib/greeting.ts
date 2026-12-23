export type GreetingKey = 'morning' | 'afternoon' | 'evening'

const MORNING_FROM_HOUR = 5
const AFTERNOON_FROM_HOUR = 12
const EVENING_FROM_HOUR = 17

const hourIn = (timeZone: string, now: Date): number =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(now))

/** By the clocks of that zone; until five in the morning it is still the evening before. */
export function greetingIn(timeZone: string, now: Date = new Date()): GreetingKey {
  const hour = hourIn(timeZone, now)
  if (hour < MORNING_FROM_HOUR || hour >= EVENING_FROM_HOUR) return 'evening'
  return hour < AFTERNOON_FROM_HOUR ? 'morning' : 'afternoon'
}

export const deviceTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
