import type { LaterIndex, SheetEntry } from './sheet-wire'

const MIN_REVISION_KEY_CHARS = 3

export function drawingKey(number: string | null | undefined): string | null {
  if (!number) return null
  const key = number
    .normalize('NFKC')
    .toLocaleLowerCase('de')
    .replace(/[^0-9a-zäöüß]/g, '')
  return /\d/.test(key) ? key : null
}

function revisionKey(number: string | null): string | null {
  const key = drawingKey(number)
  return key && key.length >= MIN_REVISION_KEY_CHARS ? key : null
}

type Rank = { kind: 'letter' | 'number'; value: number }

export function revisionRank(index: string | null | undefined): Rank | null {
  const text = index?.trim() ?? ''
  if (/^[A-Za-z]$/.test(text)) return { kind: 'letter', value: text.toUpperCase().charCodeAt(0) - 64 }
  if (/^\d{1,3}$/.test(text)) return { kind: 'number', value: Number(text) }
  return null
}

function laterThan(rank: Rank, other: Rank): boolean {
  return rank.kind === other.kind && other.value > rank.value
}

export function withLaterIndexes(sheets: readonly Omit<SheetEntry, 'laterIndex'>[]): SheetEntry[] {
  const byKey = new Map<string, Omit<SheetEntry, 'laterIndex'>[]>()
  for (const sheet of sheets) {
    const key = revisionKey(sheet.drawingNumber)
    if (key && revisionRank(sheet.revisionIndex)) byKey.set(key, [...(byKey.get(key) ?? []), sheet])
  }
  return sheets.map((sheet) => {
    const key = revisionKey(sheet.drawingNumber)
    const rank = revisionRank(sheet.revisionIndex)
    let later: LaterIndex | null = null
    let laterRank: Rank | null = null
    for (const other of key && rank ? (byKey.get(key) ?? []) : []) {
      const otherRank = revisionRank(other.revisionIndex)
      if (other.documentId === sheet.documentId || !otherRank || !rank || !laterThan(rank, otherRank)) continue
      if (laterRank && !laterThan(laterRank, otherRank)) continue
      later = { documentId: other.documentId, documentName: other.documentName, revisionIndex: other.revisionIndex! }
      laterRank = otherRank
    }
    return { ...sheet, laterIndex: later }
  })
}
