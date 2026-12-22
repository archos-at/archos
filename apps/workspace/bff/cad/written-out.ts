import { guidKey, guidSet, namesOf } from './change-selection'
import { everyMatch, refusedLine as refused, type MatchedRows as Rows, type ReadRows } from './matches'
import { numbered } from './numbering'
import { COMPOSITE, THICKNESS, unlikeOnes, type Built } from './unlike'
import { CAD_LIMITS, type CadChangeInput, type CadChangeProposal, type CadChangeRow, type CadLeftOut, type CadSet } from './wire'

type Values = CadChangeInput['properties']
type Given = Pick<CadChangeProposal, 'properties' | 'sets' | 'numbering' | 'leftOut' | 'takenIn'>

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)
const numberOf = (value: unknown): number | null => (typeof value === 'number' ? value : null)

const matched = (readRows: ReadRows, chosen: Record<string, unknown>) => everyMatch(readRows, chosen, CAD_LIMITS.rows)

function refuseTwice(lines: readonly (readonly [string, Values])[], given: Values): void {
  const key = (one: { guid: string; property: string }) => `${guidKey(one.guid)} ${one.property}`
  const seen = new Map(given.map((one, at) => [key(one), `properties[${at}]`]))
  for (const [line, values] of lines) {
    for (const one of values) {
      const other = seen.get(key(one))
      if (other) throw refused(`${other} and ${line} both set ${one.property} of element ${one.guid}. Keep one of them.`)
      seen.set(key(one), line)
    }
  }
}

const builtOf = ({ guid, type, elementId, values }: Rows['rows'][number]): Built => ({
  guid, type, elementId, composite: textOf(values[COMPOSITE]), thickness: numberOf(values[THICKNESS]),
})

const TENTHS_OF_A_MILLIMETRE = 1e4

/** Each element's own number and the difference: they stay as different from each other as they were. */
function sums(rows: Rows['rows'], property: string, add: number): Values {
  const without = rows.filter(({ values }) => numberOf(values[property]) === null)
  if (without.length > 0) {
    throw refused(`${without.length} of ${rows.length} elements have no number in ${property}: ${namesOf(without)}. Leave them out in \`leftOut\`, or name another property.`)
  }
  return rows.map(({ guid, values }) => ({
    guid,
    property,
    value: Math.round(((numberOf(values[property]) ?? 0) + add) * TENTHS_OF_A_MILLIMETRE) / TENTHS_OF_A_MILLIMETRE,
  }))
}

async function setValues({ property, value, add, useDefault, ...chosen }: CadSet, given: Given, readRows: ReadRows): Promise<{ values: Values; unlike: CadLeftOut[] }> {
  const givesBuild = property === COMPOSITE
  const named = guidSet(given.leftOut.flatMap((one) => one.guid ?? []))
  const rows = await matched(readRows, { ...chosen, ...(givesBuild ? { columns: [COMPOSITE, THICKNESS] } : add === undefined ? {} : { columns: [property] }) })
  if (rows.length === 0) throw refused(`No element matches the line that sets ${property}.`)
  const apart = givesBuild && !given.takenIn ? unlikeOnes(rows.map(builtOf)) : new Map()
  const kept = rows.filter(({ guid }) => !apart.has(guid) && !named.has(guidKey(guid)))
  if (kept.length === 0) throw refused(`Every element that matches the line that sets ${property} is left out.`)
  return {
    values: add === undefined ? kept.map(({ guid }) => ({ guid, property, ...(useDefault ? { useDefault } : { value }) })) : sums(kept, property, add),
    unlike: rows
      .filter(({ guid }) => apart.has(guid) && !named.has(guidKey(guid)))
      .map(({ guid, elementId, type }) => ({ guid, what: elementId ?? type, unlike: apart.get(guid) })),
  }
}

/** The values a change sets, each line written out: what is kept, applied in part and taken back is plain values. */
export async function writtenOut(given: Given, readRows: ReadRows): Promise<{ properties: Values; leftOut: CadLeftOut[] }> {
  const lines: [string, Values][] = []
  const leftOut: CadLeftOut[] = [...given.leftOut]
  for (const [at, one] of given.sets.entries()) {
    const { values, unlike } = await setValues(one, given, readRows)
    lines.push([`sets[${at}]`, values])
    leftOut.push(...unlike)
  }
  const named = guidSet(given.leftOut.flatMap((one) => one.guid ?? []))
  for (const [at, one] of given.numbering.entries()) {
    const { property: _property, first: _first, ...chosen } = one
    lines.push([`numbering[${at}]`, numbered(one, await matched(readRows, chosen), named)])
  }
  refuseTwice(lines, given.properties)
  const properties = [...given.properties, ...lines.flatMap(([, values]) => values)]
  if (properties.length > CAD_LIMITS.propertyValues) {
    throw refused(`One change sets at most ${CAD_LIMITS.propertyValues} values, and this one sets ${properties.length}.`)
  }
  return { properties, leftOut }
}

const thicknessBefore = ({ section }: CadChangeRow): number | null => section?.before?.thickness ?? null

/** Elements listed one by one get one build only after somebody decided about those built unlike the others. */
export function refuseUndecided(rows: readonly CadChangeRow[], { properties, takenIn }: Pick<Given, 'properties' | 'takenIn'>): void {
  if (takenIn) return
  const listed = guidSet(properties.filter(({ property }) => property === COMPOSITE).map(({ guid }) => guid))
  const builds = rows.flatMap((row): Built[] =>
    row.field === COMPOSITE && row.guid && listed.has(guidKey(row.guid))
      ? [{ guid: row.guid, type: row.type, elementId: row.elementId, composite: textOf(row.before), thickness: thicknessBefore(row) }]
      : []
  )
  const apart = unlikeOnes(builds)
  if (apart.size === 0) return
  const said = builds
    .filter(({ guid }) => apart.has(guid))
    .map(({ guid, elementId, composite, thickness }) => `${elementId ?? 'an element'} (${guid}: ${composite ?? 'no composite'}${thickness === null ? '' : `, ${thickness} m`})`)
  throw refused(
    `${said.length} of ${builds.length} elements are built unlike the others: ${said.join(', ')}. ` +
      'Send the change again with one `sets` line, which leaves them out and names them. Only when the person named them, give their words in `takenIn`; "all" names none.',
    'undecided'
  )
}
