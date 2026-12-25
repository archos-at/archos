const EXPORT_ID = '[0-9a-f]{32}'
const NAME_WITH_ID = new RegExp(`^(?:(.*)[ -])?(${EXPORT_ID})$`, 'i')
const TABLE_WITH_ID = new RegExp(`${EXPORT_ID}_all$`, 'i')
const ANY_ID = new RegExp(`(?:^|[^0-9a-f])(${EXPORT_ID})(?![0-9a-f])`, 'gi')
const DASHED_ID = /([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})/gi
const ALL_ROWS = '_all'

export interface ExportedName {
  readonly title: string
  readonly id: string | null
}

export interface ExportedFilename extends ExportedName {
  readonly stem: string
  readonly extension: string
  readonly allRows: boolean
}

export function exportedName(name: string): ExportedName {
  const match = NAME_WITH_ID.exec(name)
  return match ? { title: (match[1] ?? '').trim(), id: (match[2] as string).toLowerCase() } : { title: name.trim(), id: null }
}

export function exportedFilename(filename: string): ExportedFilename {
  const dot = filename.lastIndexOf('.')
  const extension = dot > 0 ? filename.slice(dot).toLowerCase() : ''
  const whole = dot > 0 ? filename.slice(0, dot) : filename
  const allRows = extension === '.csv' && (TABLE_WITH_ID.test(whole) || whole.endsWith(ALL_ROWS))
  const stem = allRows ? whole.slice(0, -ALL_ROWS.length) : whole
  return { ...exportedName(stem), stem, extension, allRows }
}

export function exportIdIn(text: string): string | null {
  const plain = text.replace(DASHED_ID, '$1$2$3$4$5')
  return [...plain.matchAll(ANY_ID)].pop()?.[1]?.toLowerCase() ?? null
}

export const nameKey = (name: string): string => name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
