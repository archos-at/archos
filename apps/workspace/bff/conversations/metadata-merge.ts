import { isRecord } from '@/lib/agent-api/json-record'

export function mergeMetadataEntries(
  current: Record<string, unknown>,
  entries: Record<string, unknown>,
  deepMergeKeys: readonly string[] = [],
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...current, ...entries }
  for (const key of deepMergeKeys) {
    const before = current[key]
    const after = entries[key]
    if (isRecord(before) && isRecord(after)) {
      merged[key] = { ...before, ...after }
    }
  }
  return merged
}
