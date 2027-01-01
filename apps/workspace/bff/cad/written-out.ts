import { guidKey, guidSet, namesOf } from './change-selection'
import { everyMatch, refusedLine as refused, type MatchedRows as Rows, type ReadRows } from './matches'
import { numbered } from './numbering'
import { CAD_LIMITS, type CadChangeInput, type CadChangeProposal, type CadSet } from './wire'

type Values = CadChangeInput['properties']
type Given = Pick<CadChangeProposal, 'properties' | 'sets' | 'numbering' | 'leftOut'>

const numberOf = (value: unknown): number | null => (typeof value === 'number' ? value : null)

const matched = (readRows: ReadRows, chosen: Record<string, unknown>) => everyMatch(readRows, chosen, CAD_LIMITS.propertyValues)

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

async function setValues({ property, value, add, useDefault, ...chosen }: CadSet, leftOut: ReadonlySet<string>, readRows: ReadRows): Promise<Values> {
  const rows = await matched(readRows, { ...chosen, ...(add === undefined ? {} : { columns: [property] }) })
  if (rows.length === 0) throw refused(`No element matches the line that sets ${property}.`)
  const kept = rows.filter(({ guid }) => !leftOut.has(guidKey(guid)))
  if (kept.length === 0) throw refused(`Every element that matches the line that sets ${property} is left out.`)
  return add === undefined ? kept.map(({ guid }) => ({ guid, property, ...(useDefault ? { useDefault } : { value }) })) : sums(kept, property, add)
}

/** The values a change sets, each line written out: what is kept, applied in part and taken back is plain values. */
export async function writtenOut(given: Given, readRows: ReadRows): Promise<Values> {
  const lines: [string, Values][] = []
  const named = guidSet(given.leftOut.flatMap((one) => one.guid ?? []))
  for (const [at, one] of given.sets.entries()) lines.push([`sets[${at}]`, await setValues(one, named, readRows)])
  for (const [at, one] of given.numbering.entries()) {
    const { property: _property, first: _first, ...chosen } = one
    lines.push([`numbering[${at}]`, numbered(one, await matched(readRows, chosen), named)])
  }
  refuseTwice(lines, given.properties)
  const properties = [...given.properties, ...lines.flatMap(([, values]) => values)]
  if (properties.length > CAD_LIMITS.propertyValues) {
    throw refused(`One change sets at most ${CAD_LIMITS.propertyValues} values, and this one sets ${properties.length}.`)
  }
  return properties
}
