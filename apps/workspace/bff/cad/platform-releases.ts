import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { UserSession } from '@/lib/auth/types'
import { getPlatformOrganizationId } from '@/lib/authz/platform'
import { type AuditMetadata, recordAuditEvent } from '@/lib/audit/service'
import type { CadReleaseVersion } from '@/lib/db/schema/cad-updates'
import { DOTTED_VERSION } from '@/lib/signed-release/versions'
import { currentRelease } from './release'
import { findReleaseVersion, listReleaseVersions, setRolloutShare, withdrawVersion } from './release-rules'
import { EVERY_COMPUTER, type CadReleasesView, type CadReleaseVersionView } from './update-wire'

const viewOf = (row: CadReleaseVersion): CadReleaseVersionView => ({
  version: row.version,
  share: row.share,
  withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
  withdrawnReason: row.withdrawnReason,
  updatedByEmail: row.updatedByEmail,
  updatedAt: row.updatedAt.toISOString(),
})

export async function cadReleasesView(): Promise<CadReleasesView> {
  const [release, rows] = await Promise.all([currentRelease(), listReleaseVersions()])
  return {
    release: release && {
      version: release.manifest.version,
      commit: release.manifest.commit,
      publishedAt: release.manifest.publishedAt,
      files: release.files.map(({ kind, system, file, bytes }) => ({ kind, system, file, bytes })),
    },
    versions: rows.map(viewOf),
  }
}

export function versionOf(params: { version?: string | string[] }): string {
  const version = typeof params.version === 'string' ? params.version : ''
  if (!DOTTED_VERSION.test(version)) throw new NotFoundError('There is no such version of the connector.')
  return version
}

type ReleaseAuditAction = 'platform.cad_release.rollout_set' | 'platform.cad_release.withdrawn'

async function audit(session: UserSession, request: Request, action: ReleaseAuditAction, version: string, metadata: AuditMetadata): Promise<void> {
  const organizationId = await getPlatformOrganizationId()
  if (!organizationId) {
    console.error(`[CAD releases] ${action} for ${version} without an audit event: the platform organization did not resolve`)
    return
  }
  await recordAuditEvent({
    organizationId,
    actor: { userId: session.userId, email: session.email },
    action,
    targetType: 'cad_release_version',
    targetId: version,
    metadata,
    request,
  })
}

export async function rollOut(session: UserSession, request: Request, version: string, share: number): Promise<CadReleaseVersionView> {
  const before = await findReleaseVersion(version)
  const row = await setRolloutShare(version, share, { userId: session.userId, email: session.email ?? null })
  await audit(session, request, 'platform.cad_release.rollout_set', version, { share, previous: before?.share ?? EVERY_COMPUTER })
  return viewOf(row)
}

export async function withdraw(session: UserSession, request: Request, version: string, reason: string): Promise<CadReleaseVersionView> {
  const row = await withdrawVersion(version, reason, { userId: session.userId, email: session.email ?? null })
  await audit(session, request, 'platform.cad_release.withdrawn', version, { reason: row.withdrawnReason ?? reason })
  return viewOf(row)
}
