export function zoneOf(chain: readonly string[], zones: Readonly<Record<string, string>>): string | null {
  for (const territoryId of chain) if (zones[territoryId]) return zones[territoryId]
  return null
}

export function dayIn(zone: string, now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}
