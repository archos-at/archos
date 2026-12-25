export interface ArrivedNameIndex {
  index: string
  contentHash: string
}

/** The index the file name stated when this content arrived, as the upload recorded it. */
export function arrivedNameIndexOf(metadata: unknown): ArrivedNameIndex | null {
  const recorded = (metadata as { arrivedNameIndex?: { index?: unknown; contentHash?: unknown } } | null | undefined)?.arrivedNameIndex
  return typeof recorded?.index === 'string' && typeof recorded.contentHash === 'string' ? { index: recorded.index, contentHash: recorded.contentHash } : null
}
