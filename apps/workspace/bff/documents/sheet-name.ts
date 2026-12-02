const EXTENSION = /\.[a-z0-9]{1,5}$/i
const SEPARATOR = /[\s_.\-–·]/
const TRAILING_SEPARATORS = /[\s_.\-–·]+$/
const PARTIAL_WORD = /[^\s_.\-–·]*$/
const REVISION_WORD = /(?:^|[\s_.\-–·])(?:index|idx|rev|revision|stand|fassung|version)$/i

/** „Grundriss_1OG_B.pdf“ and „Grundriss_1OG_C.pdf“ are „Grundriss 1OG“; null when they share too little. */
export function sharedSheetName(older: string | null | undefined, newer: string | null | undefined): string | null {
  if (!older?.trim() || !newer?.trim()) return null
  const a = older.trim().replace(EXTENSION, '')
  const b = newer.trim().replace(EXTENSION, '')
  let same = 0
  while (same < a.length && same < b.length && a[same]?.toLowerCase() === b[same]?.toLowerCase()) same += 1
  let stem = a.slice(0, same)
  const cutInsideAWord =
    same < a.length && same < b.length && !SEPARATOR.test(a[same] ?? '') && !SEPARATOR.test(b[same] ?? '')
  if (cutInsideAWord) stem = stem.replace(PARTIAL_WORD, '')
  for (let previous = ''; previous !== stem; ) {
    previous = stem
    stem = stem.replace(TRAILING_SEPARATORS, '').replace(REVISION_WORD, '')
  }
  const words = stem.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()
  return words.length >= 3 ? words : null
}
