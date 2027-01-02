import { elementsIn, guidSet } from './change-selection'
import { cautionOf, type CadCaution } from './caution-wire'
import { titleOf } from './change-title'
import type { CadPicture } from './picture'
import type { CadChangeInput, CadChangeRow, CadLeftOut, CadOutdatedZone, CadTakeBack } from './wire'

export interface ChangeToTell {
  cadProjectName: string
  input: Pick<CadChangeInput, 'title'>
  changes: readonly CadChangeRow[]
  rehearsed: boolean
  unrehearsed: readonly unknown[] | null
  outdatedZones: readonly CadOutdatedZone[] | null
  takeBack: CadTakeBack
  stays: readonly string[]
  cautions: readonly (string | CadCaution)[]
  leftOut: readonly CadLeftOut[]
  picture: Pick<CadPicture, 'unlike' | 'carried' | 'valuesRead'> | null
}

/** More than this nobody reads in a question before saying yes. */
export const MOST_CHARS_TOLD = 1_500

/** Each of them is looked up by its name in the open model before the question. */
export const MOST_ELEMENTS_TOLD = 10

const onOneLine = (text: string): string => text.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').replaceAll('"', "'").trim()
const quoted = (text: string): string => `"${onOneLine(text)}"`

/** A question cannot show a hidden character, and a quote inside a value would seem to end it. */
const isToldExactly = (text: string): boolean => onOneLine(text) === text

function valueInWords(value: unknown, unit: string | undefined): string | null {
  if (value === null || value === undefined) return 'nothing'
  if (typeof value === 'string') return isToldExactly(value) ? quoted(value) : null
  if (typeof value === 'number' || typeof value === 'boolean') return unit ? `${value} ${unit}` : String(value)
  return null
}

const replacesFormulaOrDefault = ({ beforeStatus, afterStatus }: CadChangeRow): boolean => beforeStatus === 'calculated' || (afterStatus ?? 'own') !== 'own'

const isPlainValue = (row: CadChangeRow): boolean =>
  row.action === 'set' && row.guid !== null && row.field !== null && isToldExactly(row.field) && !replacesFormulaOrDefault(row) &&
  !row.follows && !row.kept && !row.section && !row.part && !row.measuredFrom

function areToldApartByName(rows: readonly CadChangeRow[]): boolean {
  const names = new Set(rows.map(({ elementId }) => elementId))
  const areNamed = rows.every(({ type, elementId }) => type && elementId && isToldExactly(elementId))
  return areNamed && names.size <= MOST_ELEMENTS_TOLD && names.size === guidSet(rows.flatMap(({ guid }) => guid ?? [])).size
}

const cardSaysMore = ({ rehearsed, unrehearsed, outdatedZones, picture }: ChangeToTell): boolean =>
  !rehearsed || [unrehearsed, outdatedZones, picture?.unlike, picture?.carried].some((some) => some?.length) || Boolean(picture?.valuesRead)

const elements = (rows: readonly CadChangeRow[]): string => `${elementsIn(rows)} element(s): ${[...new Set(rows.map(({ type, elementId }) => `${type} ${quoted(elementId ?? '')}`))].join(', ')}`

const wayBack = ({ takeBack, stays }: ChangeToTell): string[] => {
  if (takeBack === 'whole') return []
  return [takeBack === 'not' ? 'It cannot be taken back afterwards.' : `Part of it cannot be taken back afterwards${stays.length > 0 ? `: ${stays.map(quoted).join(', ')}` : ''}.`]
}

/** The whole change as a question can tell it. Null where it takes the card: what has a shape, elements their names do not tell apart or too many of them, what the card warns of, and what is too long to read. */
export function changeInWords(change: ChangeToTell, written: readonly CadChangeRow[], leftOutRows: readonly CadChangeRow[]): string | null {
  if (cardSaysMore(change) || written.length === 0) return null
  if (!change.changes.every(isPlainValue) || !areToldApartByName(change.changes)) return null
  const alike = new Map<string, CadChangeRow[]>()
  for (const row of written) {
    const [before, after] = [valueInWords(row.before, row.unit), valueInWords(row.after, row.unit)]
    if (before === null || after === null) return null
    const what = `${row.field}: from ${before} to ${after}`
    alike.set(what, [...(alike.get(what) ?? []), row])
  }
  const told = [
    `${quoted(titleOf({ ...change, leftOutRows }))}, in the model ${quoted(change.cadProjectName)}.`,
    ...[...alike].map(([what, rows]) => `- ${what}, on ${elements(rows)}`),
    ...(leftOutRows.length > 0 ? [`Left out by the agent and NOT changed: ${elements(leftOutRows)}`] : []),
    ...change.leftOut.map(({ what, why }) => `Not in the change, says the agent: ${quoted(what)}, because ${quoted(why)}`),
    ...change.cautions.map((one) => `Caution: ${quoted(cautionOf(one).text)}`),
    ...wayBack(change),
  ].join('\n')
  return told.length > MOST_CHARS_TOLD ? null : told
}
