import { UnprocessableError, UpstreamError, type ApiError } from '@/lib/api/errors'
import { guidKey, guidSet } from './change-selection'
import { numbered } from './numbering'
import { COMPOSITE, THICKNESS, unlikeOnes, type Built } from './unlike'
import { CAD_LIMITS, type CadChangeInput, type CadChangeProposal, type CadChangeRow, type CadElements, type CadLeftOut, type CadSet } from './wire'

type Values = CadChangeInput['properties']
type Rows = Pick<CadElements, 'rows' | 'total'>
type ReadRows = (input: Record<string, unknown>) => Promise<Record<string, unknown>>
type Given = Pick<CadChangeProposal, 'properties' | 'sets' | 'numbering' | 'leftOut' | 'takenIn'>

const refused = (message: string, reason = 'invalid'): ApiError => new UnprocessableError(`${message} Nothing was changed.`, { reason, changed: 'none' })
const isPage = (found: Record<string, unknown>): found is Record<string, unknown> & Rows => Array.isArray(found.rows) && typeof found.total === 'number'
const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)
const numberOf = (value: unknown): number | null => (typeof value === 'number' ? value : null)

async function matched(readRows: ReadRows, chosen: Record<string, unknown>): Promise<Rows['rows']> {
  const found = await readRows({ ...chosen, limit: CAD_LIMITS.rows, offset: 0 })
  if (!isPage(found)) throw new UpstreamError('The CAD program sent elements that could not be read.')
  if (found.total > found.rows.length) throw refused(`One line reaches at most ${CAD_LIMITS.rows} elements, and ${found.total} match.`)
  return found.rows
}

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

async function setValues({ property, value, useDefault, ...chosen }: CadSet, given: Given, readRows: ReadRows): Promise<{ values: Values; unlike: CadLeftOut[] }> {
  const givesBuild = property === COMPOSITE
  const named = guidSet(given.leftOut.flatMap((one) => one.guid ?? []))
  const rows = await matched(readRows, givesBuild ? { ...chosen, columns: [COMPOSITE, THICKNESS] } : chosen)
  if (rows.length === 0) throw refused(`No element matches the line that sets ${property}.`)
  const apart = givesBuild && !given.takenIn ? unlikeOnes(rows.map(builtOf)) : new Map()
  const kept = rows.filter(({ guid }) => !apart.has(guid) && !named.has(guidKey(guid)))
  if (kept.length === 0) throw refused(`Every element that matches the line that sets ${property} is left out.`)
  return {
    values: kept.map(({ guid }) => ({ guid, property, ...(useDefault ? { useDefault } : { value }) })),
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
