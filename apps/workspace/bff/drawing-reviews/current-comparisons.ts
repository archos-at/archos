import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'

const pairKey = (row: RevisionComparisonRow): string =>
  `${row.versionId ?? ''}:${row.olderDocumentId}:${row.olderVersionId ?? ''}`

/** The pages of the newest comparison of the sheet as it is now: one pair of revisions, every page of it. */
export function currentComparisons(
  rows: readonly RevisionComparisonRow[],
  publishedVersionId: string | null
): RevisionComparisonRow[] {
  const ofNow = publishedVersionId ? rows.filter((row) => row.versionId === publishedVersionId) : [...rows]
  const newest = [...ofNow].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
  if (!newest) return []
  return ofNow.filter((row) => pairKey(row) === pairKey(newest)).sort((a, b) => a.page - b.page)
}

/** Every difference the pages that aligned counted: those listed, those past the page's limit and those a comparison kept before changes were listed one by one. */
export function differencesOf(rows: readonly RevisionComparisonRow[]): number {
  return rows.filter((row) => row.state === 'aligned').reduce((sum, row) => sum + row.differences, 0)
}

/** What each revision brought, as the changes view counts it: the differences of the newest comparison laid on it. */
export function comparedCounts(
  rows: readonly RevisionComparisonRow[],
  versionIds: readonly string[]
): Array<{ versionId: string; changes: number }> {
  return versionIds.flatMap((versionId) => {
    const current = currentComparisons(rows, versionId)
    return current.length > 0 ? [{ versionId, changes: differencesOf(current) }] : []
  })
}
