import 'server-only'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { internalRead } from '@/lib/documents/visibility'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { readSymbolSorting } from './repository'
import type { SymbolSorting } from './wire'

export async function symbolSortingOfPage(
  organizationId: string,
  target: { documentId: string; versionId: string; page: number }
): Promise<SymbolSorting | null> {
  if (!(await isOrgFeatureEnabled(FEATURE_FLAGS.drawingMeasure, organizationId))) return null
  return readSymbolSorting({ organizationId, ...target }, internalRead('reloaded'))
}
