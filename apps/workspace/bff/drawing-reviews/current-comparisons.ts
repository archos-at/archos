import type { RevisionComparisonRow } from '@/lib/db/schema/revision-comparisons'

/** Every difference the pages that aligned counted: those listed, those past the page's limit and those a comparison kept before changes were listed one by one. */
export function differencesOf(rows: readonly RevisionComparisonRow[]): number {
  return rows.filter((row) => row.state === 'aligned').reduce((sum, row) => sum + row.differences, 0)
}
