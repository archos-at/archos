export type RecordBody = Readonly<Record<string, unknown>>

const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null)

/** Every string in a value, at any depth: where a claim names another record, its id is one of them. */
export function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(stringsIn)
}

export function nameOf(id: string, bodies: ReadonlyMap<string, RecordBody>): string | null {
  const body = bodies.get(id)
  if (!body) return null
  const parent = text(body.workId) ?? text(body.editionId)
  const own = text(body.name) ?? text(body.title) ?? text(body.label)
  if (parent) return [nameOf(parent, bodies), own].filter(Boolean).join(' · ') || null
  const designation = text((body.identifiers as Record<string, unknown> | null | undefined)?.designation)
  return own && designation ? `${own} (${designation})` : own
}
