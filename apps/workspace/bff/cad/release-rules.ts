import 'server-only'
import { desc, eq, isNull, sql } from 'drizzle-orm'
import { ConflictError } from '@/lib/api/errors'
import { getCached, invalidateCached } from '@/lib/cache'
import { getDb } from '@/lib/db'
import { cadReleaseVersions, type CadReleaseVersion } from '@/lib/db/schema/cad-updates'
import { withPlatformAccess } from '@/lib/db/tenant-context'

const RULES_KEY = 'cad:release-rules'
const RULES_MS = 60_000
/** The newest versions taken back that a computer hears of; one older still runs nowhere it would matter. */
const MOST_WITHDRAWN_TOLD = 50
const PLATFORM_SCOPE = 'the rules for versions of the CAD connector hold for every office alike'

export interface CadReleaseRules {
  shares: Record<string, number>
  withdrawn: string[]
}

export const NO_RULES: CadReleaseRules = { shares: {}, withdrawn: [] }

export const listReleaseVersions = (): Promise<CadReleaseVersion[]> =>
  withPlatformAccess(PLATFORM_SCOPE, () => getDb().select().from(cadReleaseVersions).orderBy(desc(cadReleaseVersions.updatedAt)))

async function readRules(): Promise<CadReleaseRules> {
  const rows = await listReleaseVersions()
  return {
    shares: Object.fromEntries(rows.flatMap((row) => (row.share !== null && row.withdrawnAt === null ? [[row.version, row.share]] : []))),
    withdrawn: rows.filter((row) => row.withdrawnAt !== null).slice(0, MOST_WITHDRAWN_TOLD).map((row) => row.version),
  }
}

export const releaseRules = (): Promise<CadReleaseRules> => getCached(RULES_KEY, RULES_MS, readRules)

export interface PlatformActor {
  userId: string
  email: string | null
}

/** Offers a version to `share` percent of the computers, always the same ones; refused for a version taken back. */
export async function setRolloutShare(version: string, share: number, actor: PlatformActor, now = new Date()): Promise<CadReleaseVersion> {
  const written = await withPlatformAccess(PLATFORM_SCOPE, () =>
    getDb()
      .insert(cadReleaseVersions)
      .values({ version, share, updatedBy: actor.userId, updatedByEmail: actor.email, updatedAt: now })
      .onConflictDoUpdate({
        target: cadReleaseVersions.version,
        set: { share, updatedBy: actor.userId, updatedByEmail: actor.email, updatedAt: now },
        setWhere: isNull(cadReleaseVersions.withdrawnAt),
      })
      .returning()
  )
  await invalidateCached(RULES_KEY)
  if (!written[0]) throw new ConflictError(`${version} was taken back; it is not offered again.`)
  return written[0]
}

/** Takes a version back for good: it is never offered again, and a computer that runs it goes back to its installer's version. */
export async function withdrawVersion(version: string, reason: string, actor: PlatformActor, now = new Date()): Promise<CadReleaseVersion> {
  const [written] = await withPlatformAccess(PLATFORM_SCOPE, () =>
    getDb()
      .insert(cadReleaseVersions)
      .values({ version, withdrawnAt: now, withdrawnReason: reason, updatedBy: actor.userId, updatedByEmail: actor.email, updatedAt: now })
      .onConflictDoUpdate({
        target: cadReleaseVersions.version,
        set: {
          withdrawnAt: sql`coalesce(${cadReleaseVersions.withdrawnAt}, excluded.withdrawn_at)`,
          withdrawnReason: sql`coalesce(${cadReleaseVersions.withdrawnReason}, excluded.withdrawn_reason)`,
          updatedBy: actor.userId,
          updatedByEmail: actor.email,
          updatedAt: now,
        },
      })
      .returning()
  )
  await invalidateCached(RULES_KEY)
  return written
}

export const findReleaseVersion = async (version: string): Promise<CadReleaseVersion | null> =>
  (await withPlatformAccess(PLATFORM_SCOPE, () => getDb().select().from(cadReleaseVersions).where(eq(cadReleaseVersions.version, version))))[0] ?? null
