import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { personInks } from '@/lib/db/schema/person-inks'
import { withTenant } from '@/lib/db/tenant-context'
import { PERSON_INK_HUES, type PersonInks } from './wire'

async function readInks(organizationId: string, personIds: readonly string[]): Promise<Map<string, number>> {
  const rows = await getDb()
    .select({ personId: personInks.personId, ink: personInks.ink })
    .from(personInks)
    .where(and(eq(personInks.organizationId, organizationId), inArray(personInks.personId, [...personIds])))
  return new Map(rows.map((row) => [row.personId, Number(row.ink)]))
}

/** Gives whoever has no ink the least-used one, ties to the lowest, in the order given; one batch per organization at a time. */
export async function assignInks(organizationId: string, personIds: readonly string[]): Promise<Map<string, number>> {
  const wanted = [...new Set(personIds.map((id) => id.trim()).filter(Boolean))]
  if (wanted.length === 0) return new Map()
  return withTenant({ organizationId }, async () => {
    const held = await readInks(organizationId, wanted)
    const missing = wanted.filter((id) => !held.has(id))
    if (missing.length === 0) return held
    await getDb().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`person_inks:${organizationId}`}, 0))`)
      await tx.execute(sql`
        WITH wanted AS (
          SELECT given.person_id, row_number() OVER (ORDER BY given.place) AS n
          FROM unnest(${sql.param(missing)}::text[]) WITH ORDINALITY AS given(person_id, place)
          WHERE NOT EXISTS (
            SELECT 1 FROM person_inks held
            WHERE held.organization_id = ${organizationId} AND held.person_id = given.person_id
          )
        ),
        used AS (
          SELECT slot.ink, count(held.person_id) AS times
          FROM generate_series(0, ${PERSON_INK_HUES.length - 1}) AS slot(ink)
          LEFT JOIN person_inks held ON held.organization_id = ${organizationId} AND held.ink = slot.ink
          GROUP BY slot.ink
        ),
        turns AS (
          SELECT used.ink, row_number() OVER (ORDER BY used.times + step.taken, used.ink) AS n
          FROM used, generate_series(0, (SELECT count(*) FROM wanted)) AS step(taken)
        )
        INSERT INTO person_inks (organization_id, person_id, ink)
        SELECT ${organizationId}, wanted.person_id, turns.ink FROM wanted JOIN turns USING (n)
        ON CONFLICT (organization_id, person_id) DO NOTHING
      `)
    })
    return readInks(organizationId, wanted)
  })
}

export async function officeInks(organizationId: string, viewerId: string): Promise<PersonInks> {
  await assignInks(organizationId, [viewerId])
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ personId: personInks.personId, ink: personInks.ink })
      .from(personInks)
      .where(eq(personInks.organizationId, organizationId))
  )
  return Object.fromEntries(rows.map((row) => [row.personId, Number(row.ink)]))
}

const MEMO_LIMIT = 10_000
const memo = new Map<string, number>()

/** For a path as hot as a pointer moving: an ink never changes, so the process keeps it once read. */
export async function personInk(organizationId: string, personId: string): Promise<number | null> {
  const key = `${organizationId}\u0000${personId}`
  const kept = memo.get(key)
  if (kept !== undefined) return kept
  try {
    const ink = (await assignInks(organizationId, [personId])).get(personId.trim()) ?? null
    if (ink === null) return null
    if (memo.size >= MEMO_LIMIT) memo.clear()
    memo.set(key, ink)
    return ink
  } catch (error) {
    console.warn(`[person-inks] could not read the ink of a person in ${organizationId}:`, error)
    return null
  }
}
