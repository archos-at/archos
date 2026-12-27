export function wallTimeToInstant(wallUtcMs: number, timeZone: string): number {
  let instant = wallUtcMs - offsetMs(wallUtcMs, timeZone)
  instant = wallUtcMs - offsetMs(instant, timeZone)
  return instant
}

function offsetMs(instant: number, timeZone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(instant))
    .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name)
  if (!match) return 0
  const minutes = Number(match[2]) * 60 + Number(match[3])
  return (match[1] === '-' ? -minutes : minutes) * 60_000
}
