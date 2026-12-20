import 'server-only'
import { countDocumentsByOrganization, sumStorageBytes } from './repository'
import { STORAGE_QUOTA_SETTING, effectiveQuotaFromSettings } from './service'
import {
  configuredUploadLimit,
  effectiveUploadLimit,
  uploadLimitBounds,
  type UploadLimitBounds,
} from './upload-limit'
import { findOrganizations, ORGANIZATION_PAGE_MAX } from '@/lib/organizations/repository'
import { getOrganizationDisplayNames } from '@/lib/organizations/display-names'
import { inPool } from '@/lib/utils/in-pool'

export interface OrganizationStorageRow {
  organizationId: string
  displayName: string | null
  usedBytes: number
  documents: number
  quotaBytes: number | null
  inherited: boolean
  maxUploadFileBytes: number | null
  effectiveMaxUploadFileBytes: number
}

export interface PlatformStorageOverview {
  organizations: OrganizationStorageRow[]
  totals: {
    usedBytes: number
    documents: number
    organizations: number
  }
  truncated: boolean
  uploadLimit: UploadLimitBounds
}

const USAGE_READS_AT_ONCE = 8

export async function storedBytesOf(organizationIds: readonly string[]): Promise<Map<string, number>> {
  const bytes = await inPool(organizationIds, USAGE_READS_AT_ONCE, sumStorageBytes)
  return new Map(organizationIds.map((organizationId, index) => [organizationId, bytes[index]]))
}

export async function getPlatformStorageOverview(): Promise<PlatformStorageOverview> {
  const [documentsByOrg, page] = await Promise.all([
    countDocumentsByOrganization(),
    findOrganizations(ORGANIZATION_PAGE_MAX),
  ])

  const settingsById = new Map(
    page.organizations.map((org) => [
      org.workosOrganizationId,
      (org.settings as Record<string, unknown> | null) ?? {},
    ]),
  )
  const names = new Map(
    page.organizations.map((org) => [org.workosOrganizationId, org.displayName ?? null]),
  )

  const ids = [...new Set<string>([...documentsByOrg.keys(), ...settingsById.keys()])]
  const [resolved, bytesByOrg] = await Promise.all([
    getOrganizationDisplayNames(ids.filter((id) => !names.get(id))),
    storedBytesOf(ids),
  ])
  const bounds = uploadLimitBounds()

  const rows = ids.map((organizationId): OrganizationStorageRow => {
    const settings = settingsById.get(organizationId) ?? {}
    const ownUploadLimit = configuredUploadLimit(settings)

    return {
      organizationId,
      displayName: names.get(organizationId) ?? resolved.get(organizationId) ?? null,
      usedBytes: bytesByOrg.get(organizationId) ?? 0,
      documents: documentsByOrg.get(organizationId) ?? 0,
      quotaBytes: effectiveQuotaFromSettings(settings),
      inherited: !(STORAGE_QUOTA_SETTING in settings),
      maxUploadFileBytes: ownUploadLimit,
      effectiveMaxUploadFileBytes: effectiveUploadLimit(ownUploadLimit, bounds),
    }
  })

  rows.sort((a, b) => b.usedBytes - a.usedBytes)

  return {
    organizations: rows,
    totals: {
      usedBytes: rows.reduce((sum, row) => sum + row.usedBytes, 0),
      documents: rows.reduce((sum, row) => sum + row.documents, 0),
      organizations: rows.length,
    },
    truncated: page.truncated,
    uploadLimit: bounds,
  }
}
