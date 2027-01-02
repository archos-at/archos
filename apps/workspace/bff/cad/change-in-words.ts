import { elementName, elementsIn } from './change-selection'
import { cautionOf, type CadCaution } from './caution-wire'
import { titleOf } from './change-title'
import type { CadChangeInput, CadChangeRow, CadOutdatedZone, CadTakeBack } from './wire'

export interface ChangeToTell {
  cadProjectName: string
  input: Pick<CadChangeInput, 'title'>
  changes: readonly CadChangeRow[]
  rehearsed: boolean
  unrehearsed: readonly unknown[] | null
  outdatedZones: readonly CadOutdatedZone[] | null
  takeBack: CadTakeBack
  cautions: readonly (string | CadCaution)[]
}

/** More than this nobody reads in a question before saying yes. */
export const MOST_CHARS_TOLD = 1_500

const onOneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

function valueInWords(value: unknown, unit: string | undefined): string | null {
  if (value === null || value === undefined) return 'nothing'
  if (typeof value === 'string') return `"${onOneLine(value)}"`
  if (typeof value === 'number' || typeof value === 'boolean') return unit ? `${value} ${unit}` : String(value)
  return null
}

const isPlainValue = ({ action, guid, field, follows, kept, section, part, measuredFrom }: CadChangeRow): boolean =>
  action === 'set' && guid !== null && field !== null && !follows && !kept && !section && !part && !measuredFrom

const names = (rows: readonly CadChangeRow[]): string => [...new Set(rows.map(elementName))].map(onOneLine).join(', ')
const elements = (rows: readonly CadChangeRow[]): string => `${elementsIn(rows)} element(s): ${names(rows)}`

/** The whole change as a question can tell it. Null where it takes the card: what has a shape, what Archicad cannot rehearse, and what is too long to read. */
export function changeInWords(change: ChangeToTell, written: readonly CadChangeRow[], leftOutRows: readonly CadChangeRow[]): string | null {
  if (!change.rehearsed || change.unrehearsed?.length || change.outdatedZones?.length) return null
  if (written.length === 0 || !change.changes.every(isPlainValue)) return null
  const alike = new Map<string, CadChangeRow[]>()
  for (const row of written) {
    const [before, after] = [valueInWords(row.before, row.unit), valueInWords(row.after, row.unit)]
    if (before === null || after === null) return null
    const what = `${onOneLine(row.field ?? '')}: from ${before} to ${after}`
    alike.set(what, [...(alike.get(what) ?? []), row])
  }
  const told = [
    `"${onOneLine(titleOf({ ...change, leftOutRows }))}", in the model "${onOneLine(change.cadProjectName)}".`,
    ...[...alike].map(([what, rows]) => `- ${what}, on ${elements(rows)}`),
    ...(leftOutRows.length > 0 ? [`Left out by the agent and NOT changed: ${elements(leftOutRows)}`] : []),
    ...change.cautions.map((one) => `Caution: ${onOneLine(cautionOf(one).text)}`),
    ...(change.takeBack === 'whole' ? [] : ['Archicad may not be able to take all of it back.']),
  ].join('\n')
  return told.length > MOST_CHARS_TOLD ? null : told
}
