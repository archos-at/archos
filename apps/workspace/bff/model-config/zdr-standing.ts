import 'server-only'
import { isZdrApplicableForOrg } from './org-catalog'
import type { ZdrStanding } from './provider-keeping'
import { getZdrCoverage, UNKNOWN_COVERAGE } from './zdr-coverage'

export async function zdrStandingOf(organizationId: string, zdrOnly: boolean): Promise<ZdrStanding> {
  const [applicable, coverage] = await Promise.allSettled([
    isZdrApplicableForOrg(organizationId),
    zdrOnly ? getZdrCoverage(organizationId) : Promise.resolve(null),
  ])
  if (applicable.status === 'rejected') console.warn('[Model Config] Whether zero data retention applies is unknown:', applicable.reason)
  if (coverage.status === 'rejected') console.warn('[Model Config] Zero data retention coverage is unknown:', coverage.reason)
  const zdrApplicable = applicable.status === 'fulfilled' ? applicable.value : null
  if (!zdrOnly || zdrApplicable === false) return { zdrOnly, zdrApplicable, zdrCoverage: null }
  return { zdrOnly, zdrApplicable, zdrCoverage: coverage.status === 'fulfilled' ? coverage.value : UNKNOWN_COVERAGE }
}
