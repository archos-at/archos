import 'server-only'
import { and, countDistinct, eq, gt } from 'drizzle-orm'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getDb } from '@/lib/db'
import { fileServerKeptFiles } from '@/lib/db/schema/file-servers'
import { withTenant } from '@/lib/db/tenant-context'

export const WITHOUT_A_LIST = 10
const ONE_GO_MS = 5 * 60_000

/** How many files this would make that somebody keeps in one go, over one call or several, or null while they are few. */
export async function manyInOneGo({ organizationId, userId }: AuthorizedSession, projectId: string, paths: readonly string[]): Promise<number | null> {
  const [lately] = await withTenant({ organizationId, userId }, () =>
    getDb()
      .select({ files: countDistinct(fileServerKeptFiles.pathKey) })
      .from(fileServerKeptFiles)
      .where(
        and(
          eq(fileServerKeptFiles.organizationId, organizationId),
          eq(fileServerKeptFiles.projectId, projectId),
          eq(fileServerKeptFiles.keptBy, userId),
          gt(fileServerKeptFiles.keptAt, new Date(Date.now() - ONE_GO_MS))
        )
      )
  )
  const files = new Set(paths).size + (lately?.files ?? 0)
  return files > WITHOUT_A_LIST ? files : null
}
