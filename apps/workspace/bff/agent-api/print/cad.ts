import { missedLine } from '@/lib/cad/older-connector'
import { valuesByProperty, valuesReadOf } from '@/lib/cad/picture'
import { COMPOSITE } from '@/lib/cad/whole-names'
import { isRecord } from '../json-record'
import { type Row, isEmpty, oneLine, quotedWord } from './cell'
import type { Layout } from './layout'
import type { Section } from './page'
import { type Column, recordsIn, table } from './table'

const column = (label: string, of: (row: Row) => unknown, key = label): Column => ({ label, keys: [key], of })
const plainColumn = (label: string, key = label): Column => column(label, (row) => row[key], key)
const valueOf = (value: unknown): unknown => (isRecord(value) || Array.isArray(value) ? JSON.stringify(value) : value)
const REFERENCES: Readonly<Record<string, string>> = {
  projectZero: 'project zero',
  seaLevel: 'sea level',
  wallBase: 'the base of its wall',
  wallTop: 'the top of its wall',
}
function measuredFrom(value: unknown): string | undefined {
  if (!isRecord(value) || typeof value.point !== 'string') return undefined
  if (value.point !== 'story') return REFERENCES[value.point]
  return `the level of story ${String(value.story)}${typeof value.storyName === 'string' ? ` ${quotedWord(value.storyName)}` : ''}`
}
const MEASURED_FROM = column('measured from', (row) => measuredFrom(row.measuredFrom), 'measuredFrom')

const namesOf = (value: unknown): string => (Array.isArray(value) ? value : []).map((name) => quotedWord(String(name))).join(', ')
const listed = (label: string, names: unknown): string[] => (Array.isArray(names) && names.length > 0 ? [`${label} (${names.length}): ${namesOf(names)}`] : [])

const missedWithoutValue = ({ missedWithoutValue: missed }: Row): string[] => (Array.isArray(missed) && missed.length > 0 ? [missedLine(missed.map(String))] : [])

function composites({ composites: names, compositeThicknesses, compositeLayers }: Row): string[] {
  if (!Array.isArray(names) || names.length === 0) return []
  const thick = isRecord(compositeThicknesses) ? compositeThicknesses : {}
  const built = isRecord(compositeLayers) ? compositeLayers : {}
  const shown = names.map(String).map((name) => {
    const layers = recordsIn(built[name]).map((layer) => `${quotedWord(String(layer.name))} ${String(layer.thickness)}`)
    return `${quotedWord(name)}${typeof thick[name] === 'number' ? ` ${thick[name]} m` : ''}${layers.length > 0 ? ` (${layers.join(', ')})` : ''}`
  })
  return [`composites with their whole thickness and their layers from the outside in (${names.length}): ${shown.join(', ')}`]
}

function editability(properties: readonly Row[]): string[] {
  const calculated = properties.filter((one) => one.calculated === true && one.editable === true).map(({ key }) => String(key))
  const keys = (editable: boolean) => properties.filter((one) => one.editable === editable).map(({ key }) => String(key))
  return [
    ...(keys(true).length > 0 ? [`can be set in \`properties\`: ${keys(true).join(', ')}`] : []),
    ...(keys(false).length > 0 ? [`read-only: ${keys(false).join(', ')}`] : []),
    ...(calculated.length > 0 ? [`calculated by a formula, which a new value would replace: ${calculated.join(', ')}`] : []),
  ]
}

function part(rows: readonly Row[], columns: readonly Column[], title: string): Section {
  const { section, shared } = table(rows, columns)
  return { ...section, lead: `${shared.length > 0 ? `${title}, all with ${shared.join(', ')}` : title}\n${section.lead}` }
}

const ELEMENT_COLUMNS = [plainColumn('guid'), plainColumn('type'), plainColumn('id', 'elementId'), plainColumn('story')]

const GROUP_COLUMNS = [
  plainColumn('count'),
  plainColumn('type'),
  plainColumn('id starts with', 'idPrefix'),
  column('composite', (row) => row.composite ?? 'none'),
  plainColumn('thickness [m]', 'thickness'),
]

function elements(body: Row): Layout {
  const groups = recordsIn(body.groups)
  const properties = recordsIn(body.columns)
  const unknown = Array.isArray(body.unknownColumns) ? body.unknownColumns : []
  return {
    noun: 'elements',
    rows: recordsIn(body.rows),
    columns: [
      ...ELEMENT_COLUMNS,
      ...properties.flatMap(({ key, unit }) => [
        column(isEmpty(unit) ? String(key) : `${String(key)} [${String(unit)}]`, (row) => (isRecord(row.values) ? valueOf(row.values[String(key)]) : undefined)),
        column(`${String(key)} measured from`, (row) => measuredFrom(isRecord(row.measuredFrom) ? row.measuredFrom[String(key)] : undefined)),
      ]),
    ],
    facts: [...missedWithoutValue(body), ...editability(properties)],
    sections: groups.length > 1 ? [part(groups, GROUP_COLUMNS, `All ${String(body.total)} matched elements by what they are now`)] : [],
    ...(typeof body.total === 'number' ? { total: body.total } : {}),
    notes: [
      ...(unknown.length > 0 ? [`No property is called ${unknown.join(', ')}: find its key with view: properties.`] : []),
      ...listed('asked for, but not in the open model', body.notFound),
    ],
  }
}

const CHANGE_COLUMNS = [
  plainColumn('guid'),
  plainColumn('element', 'elementId'),
  plainColumn('type'),
  plainColumn('library part', 'part'),
  plainColumn('story'),
  plainColumn('action'),
  plainColumn('field'),
  column('before', (row) => valueOf(row.before)),
  column('after', (row) => valueOf(row.after)),
  plainColumn('unit'),
  MEASURED_FROM,
]

const isComputed = (row: Row): boolean => row.follows === true

const fieldsOf = (picture: unknown): Row => (isRecord(picture) && isRecord(picture.fields) ? picture.fields : {})

function namedIn(fields: Row, key: unknown): string {
  const told = fields[String(key)]
  const name = isRecord(told) && typeof told.name === 'string' ? told.name : ''
  return name && name !== key ? `${String(key)} ${quotedWord(name)}` : String(key)
}

function computedSection(rows: readonly Row[], picture: unknown): Section[] {
  if (rows.length === 0) return []
  const fields = fieldsOf(picture)
  const columns = [
    plainColumn('guid'),
    plainColumn('element', 'elementId'),
    plainColumn('type'),
    plainColumn('library part', 'part'),
    column('property', (row) => namedIn(fields, row.field), 'field'),
    column('before', (row) => valueOf(row.before)),
    column('after', (row) => valueOf(row.after)),
    plainColumn('unit'),
    MEASURED_FROM,
  ]
  const title = `What Archicad works out along with it (${rows.length}): not asked, never counted, and never left out by itself. The card shows these values, so no caution repeats them`
  return [part(rows, columns, title)]
}

function partFacts(rows: readonly Row[]): string[] {
  const elements = new Map<string, Set<unknown>>()
  for (const row of rows) if (typeof row.part === 'string') elements.set(row.part, (elements.get(row.part) ?? new Set()).add(row.guid ?? row))
  if (elements.size === 0) return []
  return [`library parts of the elements: ${[...elements].map(([name, guids]) => `${guids.size} × ${quotedWord(name)}`).join(', ')}`]
}

function identityFacts(picture: unknown): string[] {
  const properties = valuesByProperty(isRecord(picture) ? picture.identities : undefined)
  if (properties.length === 0) return []
  const fields = fieldsOf(picture)
  const said = properties.map(({ key, values }) => `${namedIn(fields, key)}: ${values.map(({ value, elements }) => `${quotedWord(value)} ${elements}`).join(', ')}`)
  return [`what the elements are, by Archicad's own values, each with how many elements have it; the card shows them: ${said.join('; ')}`]
}

function valuesReadFacts(picture: unknown): string[] {
  const read = valuesReadOf(picture)
  return read ? [`Archicad's own values were read for ${read.elements} of ${read.of} elements; what Archicad works out for the rest is not on the card`] : []
}

const LEFT_OUT_COLUMNS = [plainColumn('what'), plainColumn('why'), plainColumn('guid')]

/** What nobody has seen before the person decides, and what they are told instead. */
function unrehearsedFacts(body: Row): string[] {
  const open = recordsIn(body.unrehearsed)
  if (open.length === 0) return body.rehearsed === false ? ['Archicad could not rehearse it; the values after are what the commands foretell'] : []
  return open.map(({ step, command, note, reason, touches }) => {
    const reached = recordsIn(touches).map(({ does, what }) => `${String(does)} ${quotedWord(String(what))}`)
    const named = reached.length > 0 ? ` and names by itself: ${reached.join(', ')}` : ''
    const told = `The card tells the person: ${quotedWord(String(note ?? command))}${named}`
    return `step ${String(step)}, ${String(command)}, not rehearsed: ${oneLine(String(reason))} ${told}`
  })
}

const UNLIKE_NAMED = 12

function unlikeFacts(rows: readonly Row[], picture: unknown): string[] {
  const apart = isRecord(picture) && Array.isArray(picture.unlike) ? picture.unlike : []
  if (apart.length === 0) return []
  const said = apart.slice(0, UNLIKE_NAMED).map((guid) => {
    const own = rows.filter((row) => row.guid === guid)
    const built = own.find(({ field }) => field === COMPOSITE)
    const thickness = own.map((row) => thicknessOn(row, 'before')).find((one) => typeof one === 'number')
    const how = [...(built ? [String(built.before ?? 'no composite')] : []), ...(thickness === undefined ? [] : [`${thickness} m`])]
    return `${String(own[0]?.elementId ?? guid)}${how.length > 0 ? ` (${how.join(', ')})` : ''}`
  })
  const more = apart.length - said.length
  return [`${apart.length} of the elements differ from most others of their type in build or name and are part of the change: ${said.join(', ')}${more > 0 ? ` and ${more} more` : ''}. The card marks them, and the person can leave them out there`]
}

function carriedFacts(picture: unknown): string[] {
  const along = isRecord(picture) ? recordsIn(picture.carried) : []
  if (along.length === 0) return []
  return [`moves along with its host, without a value of its own here: ${along.map(({ type, count }) => `${String(count)} ${String(type)}`).join(', ')}. The card says so`]
}

const replacesFormula = (row: Row): boolean => row.beforeStatus === 'calculated' && row.afterStatus === 'own'

function formulaFacts(rows: readonly Row[]): string[] {
  const replaced = rows.filter(replacesFormula)
  if (replaced.length === 0) return []
  const fields = [...new Set(replaced.map(({ field }) => String(field)))].join(', ')
  return [`A formula gives ${fields} now, and typed values would replace it on ${replaced.length} element(s). The card warns of it`]
}

const thicknessOn = (row: Row, side: 'before' | 'after'): unknown => {
  const at = isRecord(row.section) ? row.section[side] : null
  return isRecord(at) ? at.thickness : undefined
}

/** What was asked for and what a build-up really gives are two numbers, and the person hears the real one. */
function thicknessFacts(rows: readonly Row[]): string[] {
  const counted = new Map<string, number>()
  for (const row of rows) {
    const [before, after] = [thicknessOn(row, 'before'), thicknessOn(row, 'after')]
    if (typeof before === 'number' && typeof after === 'number' && before !== after) {
      const said = `from ${before} m to ${after} m`
      counted.set(said, (counted.get(said) ?? 0) + 1)
    }
  }
  if (counted.size === 0) return []
  return [`thickness really goes ${[...counted].map(([said, count]) => `${said} on ${count} element(s)`).join(', ')}. When the person asked for another number, say so`]
}

function sumsByLayer(composite: Row): Map<string, number> {
  const sums = new Map<string, number>()
  for (const { name, thickness } of recordsIn(composite.layers)) sums.set(String(name), Math.round(((sums.get(String(name)) ?? 0) + Number(thickness)) * 1e4) / 1e4)
  return sums
}

/** A thicker wall can be another wall. An architect wants to hear of the other brick before anything else. */
function buildUpFacts(rows: readonly Row[], picture: unknown): string[] {
  const known = isRecord(picture) && isRecord(picture.composites) ? picture.composites : {}
  const pairs = new Map(rows.map(({ before, after }) => [`${String(before)}\n${String(after)}`, [known[String(before)], known[String(after)], before, after] as const]))
  return [...pairs.values()].flatMap(([from, to, before, after]) => {
    if (!isRecord(from) || !isRecord(to) || before === after) return []
    const [was, becomes] = [sumsByLayer(from), sumsByLayer(to)]
    const inMetres = (thickness: number | undefined): string => (thickness === undefined ? 'none' : `${thickness} m`)
    const changed = [...new Set([...was.keys(), ...becomes.keys()])].filter((name) => was.get(name) !== becomes.get(name))
    const said = changed.map((name) => `${quotedWord(name)} ${inMetres(was.get(name))} → ${inMetres(becomes.get(name))}`)
    return [
      ...(said.length > 0 ? [`layers that change from ${quotedWord(String(before))} to ${quotedWord(String(after))}: ${said.join(', ')}. Say them with the new thickness, before anything else`] : []),
    ]
  })
}

const saidValue = (value: unknown): string => (isEmpty(value) ? 'no value' : quotedWord(String(valueOf(value))))

function notReachedFacts(notReached: unknown): string[] {
  return recordsIn(notReached).map(({ property, types, stories, reached, total, withoutValue, others }) => {
    const where = Array.isArray(stories) ? ` on story ${stories.join(', ')}` : ''
    const kind = Array.isArray(types) ? types.join(', ') : 'element'
    const unset = isRecord(withoutValue) ? withoutValue : null
    const untold = unset ? ` ${String(unset.count)} have no ${Array.isArray(unset.properties) ? unset.properties.join(' or ') : 'value'}, so the search could not tell: ${oneLine(String(unset.names))}.` : ''
    const rest = recordsIn(others).map(({ has, count }) => `${String(count)} with ${oneLine(String(has))}`)
    return `the search for ${String(property)} reaches ${String(reached)} of ${String(total)} ${kind}${where}.${untold}${rest.length > 0 ? ` Outside its condition: ${rest.join('; ')}` : ''}`
  })
}

function doubledFacts(doubled: unknown): string[] {
  const twice = recordsIn(doubled)
  if (twice.length === 0) return []
  return [`numbers that more than one element would have afterwards: ${twice.map(({ value, names }) => `${quotedWord(String(value))} on ${oneLine(String(names))}`).join('; ')}`]
}

function takenOutFacts(takenOut: unknown): string[] {
  const before = recordsIn(takenOut)
  if (before.length === 0) return []
  const said = before.slice(0, UNLIKE_NAMED).map(({ guid, elementId, field, wanted, times }) => {
    const what = isEmpty(field) ? '' : `, ${String(field)} ${saidValue(wanted)}`
    return `${String(elementId ?? guid)}${what}${Number(times) > 1 ? `, ${String(times)} times` : ''}`
  })
  const more = before.length - said.length
  return [`the person took these out when an earlier change would have done the same to them: ${said.join('; ')}${more > 0 ? ` and ${more} more` : ''}`]
}

function leftBehindFacts(leftBehind: unknown, changes: readonly Row[]): string[] {
  const names = new Map(changes.map(({ guid, elementId }) => [String(guid).toLowerCase(), String(elementId ?? guid)]))
  return recordsIn(leftBehind).map(({ property, has, guids, othersHave, othersWithIt, others, nowLike }) => {
    const own = (Array.isArray(guids) ? guids : []).map((guid) => names.get(String(guid).toLowerCase()) ?? String(guid))
    return `${shortNames(own)} keep ${String(property)} ${quotedWord(String(has))}; ${String(othersWithIt)} of the ${String(others)} others with ${quotedWord(String(nowLike))} have ${quotedWord(String(othersHave))}`
  })
}

const shortNames = (names: readonly string[]): string => `${names.slice(0, UNLIKE_NAMED).join(', ')}${names.length > UNLIKE_NAMED ? ` and ${names.length - UNLIKE_NAMED} more` : ''}`

function findingFacts({ findings, changes }: Row): string[] {
  if (!isRecord(findings)) return []
  const { alreadySo, notReached, doubled, takenOutBefore, leftBehind, notCompared } = findings
  return [
    ...(typeof alreadySo === 'number' ? [`already so in the model, and therefore not in the change: ${alreadySo} value(s)`] : []),
    ...leftBehindFacts(leftBehind, recordsIn(changes)),
    ...notReachedFacts(notReached),
    ...doubledFacts(doubled),
    ...takenOutFacts(takenOutBefore),
    ...(typeof notCompared === 'string' ? [`not compared with the rest of the model: ${notCompared === 'too_many' ? 'it has too many elements of this kind' : 'Archicad did not answer in time'}`] : []),
  ]
}

const elementOf = ({ elementId, type, guid }: Row): string => String(elementId ?? type ?? guid ?? 'an element')

function shortList(rows: readonly Row[], said: (row: Row) => string): string {
  const more = rows.length - UNLIKE_NAMED
  return `${rows.slice(0, UNLIKE_NAMED).map(said).join('; ')}${more > 0 ? ` and ${more} more` : ''}`
}

function deviationFacts(outcome: Row, { leftOutByPerson }: Row): string[] {
  const different = recordsIn(outcome.notConfirmed)
  const besides = recordsIn(outcome.alsoChanged)
  const without = Array.isArray(leftOutByPerson) ? leftOutByPerson.map((guid) => ({ guid })) : []
  const field = ({ field: name }: Row): string => (isEmpty(name) ? '' : ` ${String(name)}`)
  return [
    ...(different.length > 0 ? [`not as asked when read back: ${shortList(different, (row) => `${elementOf(row)}${field(row)}, asked ${saidValue(row.after)}, ${isEmpty(row.found) ? 'could not be confirmed' : `found ${saidValue(row.found)}`}`)}`] : []),
    ...(besides.length > 0 ? [`changed besides what was asked: ${shortList(besides, (row) => `${elementOf(row)} (${String(row.type)}) ${String(row.action)}${field(row)}${isEmpty(row.field) ? '' : ` ${saidValue(row.before)} → ${saidValue(row.after)}`}`)}`] : []),
    ...(without.length > 0 ? [`left out by the person and not changed (${without.length}): ${shortList(without, ({ guid }) => String(guid))}`] : []),
  ]
}

const isChange = (body: Row): boolean => Array.isArray(body.changes) && typeof body.id === 'string' && 'cadProjectName' in body

const WAITING: Record<string, string> = {
  question: 'Archicad is probably asking the person something: it goes on once they answer there',
  drawing: 'the person is drawing in Archicad: it goes on once they finish',
}

const squareMetres = (value: unknown): string | null => (typeof value === 'number' ? `${value} m²` : null)

function zoneArea(zone: Row): string {
  const area = isRecord(zone.area) ? zone.area : {}
  const [before, after] = [squareMetres(area.before), squareMetres(area.after)]
  const name = [zone.number, zone.name].filter((part) => typeof part === 'string' && part !== '').join(' ') || String(zone.guid)
  return `${quotedWord(name)}${before ? ` ${after ? `${before} → ${after}` : `${before} before`}` : ''}`
}

const zonesCounted = (zones: readonly Row[]): string => `${zones.length} (${zones.map(zoneArea).join(', ')})`

function zoneFacts(body: Row, outcome: Row): string[] {
  const updated = recordsIn(outcome.updatedZones)
  const outdated = recordsIn(outcome.outdatedZones ?? body.outdatedZones)
  const beside = recordsIn(body.outdatedZones)
  if (body.status === 'applied' && outcome.zonesFollow === true) return [`zones being updated right now: ${zonesCounted(outdated)}. The person has nothing to do for them`]
  if (body.status === 'applied')
    return [
      ...(updated.length > 0 ? [`zones updated along with it, with their area: ${zonesCounted(updated)}`] : []),
      ...(outdated.length > 0 ? [`zones that could NOT be updated, which the card names and asks the person to update in Archicad: ${zonesCounted(outdated)}`] : []),
    ]
  if (beside.length === 0) return []
  return [`zones that applying it updates along with it, with their area as the card shows it: ${zonesCounted(beside)}. The person has nothing to do for them`]
}

function newFacts(rows: readonly Row[]): string[] {
  const added = rows.filter(({ kept }) => kept === true)
  if (added.length === 0) return []
  return [`new in the project with it, and staying there after the change is taken back: ${added.map(({ type, elementId }) => `${String(type)} ${quotedWord(String(elementId))}`).join(', ')}`]
}

function wayBackFacts({ takeBack, stays }: Row): string[] {
  if (!Array.isArray(stays) || stays.length === 0) return []
  if (takeBack === 'not') return ['once applied it CANNOT be taken back, and the card says so']
  return [`stays when the change is taken back, and the card says so: ${stays.map((one) => oneLine(String(one))).join(', ')}`]
}

function cautionOfRow(one: unknown): string {
  if (!isRecord(one)) return oneLine(String(one))
  const elements = Array.isArray(one.elements) ? one.elements.length : 0
  return `${oneLine(String(one.text))}${elements > 0 ? ` [beside it a button leaves out its ${elements} element(s)]` : ''}`
}

function cautionFacts({ cautions, status }: Row): string[] {
  if (!Array.isArray(cautions) || cautions.length === 0) return []
  const lead = status === 'previewed' ? 'the card warns above its button' : 'the card warned before the person decided'
  return [`${lead}: ${cautions.map(cautionOfRow).join(' ')}`]
}

const previewFacts = (rows: readonly Row[], body: Row): string[] => [
  ...unrehearsedFacts(body),
  ...newFacts(rows),
  ...formulaFacts(rows),
  ...thicknessFacts(rows),
  ...buildUpFacts(rows, body.picture),
  ...unlikeFacts(rows, body.picture),
  ...findingFacts(body),
  ...carriedFacts(body.picture),
  ...wayBackFacts(body),
]

const READY = ' It is ready for the person to accept or decline; until then nothing in the model has changed.'

export function cadChange(body: Row): Layout | null {
  if (!isChange(body)) return null
  const outcome = isRecord(body.outcome) ? body.outcome : {}
  const error = isRecord(outcome.error) ? outcome.error : null
  const leftOut = recordsIn(body.leftOut)
  const rows = recordsIn(body.changes)
  const asked = rows.filter((row) => !isComputed(row))
  return {
    noun: 'changed values',
    rows: asked,
    columns: CHANGE_COLUMNS,
    head: [`Change ${String(body.id)}, "${String(body.title)}", in ${String(body.cadProjectName)}: ${String(body.status)}.${body.status === 'previewed' ? READY : ''}`],
    facts: [
      ...missedWithoutValue(body),
      ...(typeof body.reason === 'string' ? [`reason: ${oneLine(body.reason)}`] : []),
      ...cautionFacts(body),
      ...partFacts(asked),
      ...identityFacts(body.picture),
      ...valuesReadFacts(body.picture),
      ...(body.status === 'previewed' ? previewFacts(asked, body) : []),
      ...(typeof outcome.verified === 'number' ? [`read back: ${outcome.verified} as planned, ${String(outcome.unverified ?? 0)} not confirmed`] : []),
      ...(Number(outcome.answered ?? 0) > 0 ? [`carried out by Archicad's own word, which cannot be read back: ${String(outcome.answered)} step(s)`] : []),
      ...(body.status === 'applied' ? deviationFacts(outcome, body) : []),
      ...recordsIn(outcome.missed).slice(0, UNLIKE_NAMED).map(({ message }) => `not done: ${oneLine(String(message))}`),
      ...zoneFacts(body, outcome),
      ...(typeof body.waiting === 'string' && WAITING[body.waiting] ? [WAITING[body.waiting]] : []),
      ...(error ? [`${String(error.code)}: ${String(error.message)}`] : []),
    ],
    opening: leftOut.length > 0 ? [part(leftOut, LEFT_OUT_COLUMNS, 'Left out, so they stay as they are')] : [],
    sections: computedSection(rows.filter(isComputed), body.picture),
  }
}

const inFileOfModel = (rows: readonly Row[]): string => rows.map((row) => `${String(row.type)} ${String(row.inFile)} of ${String(row.inModel)}`).join(', ')

const isShort = (row: Row): boolean => Number(row.inFile) < Number(row.inModel)

function coverageFacts(coverage: unknown): string[] {
  if (!Array.isArray(coverage)) return ['not counted: how much of the open model the exported file holds']
  const counted = recordsIn(coverage)
  const short = counted.filter(isShort)
  return [`in the exported file: ${inFileOfModel(counted)}`, ...(short.length > 0 ? [`INCOMPLETE, tell the person: ${inFileOfModel(short)}`] : [])]
}

const READING_COLUMNS = [plainColumn('value', 'reading'), plainColumn('elements', 'total'), plainColumn('named', 'names')]

const MOST_NAMED = 8

const elementsIn = (group: Row): string => {
  const names = recordsIn(group.elements).map((element) => [element.name ?? element.globalId, element.storeyName].filter(Boolean).join(', '))
  return `${names.slice(0, MOST_NAMED).join('; ')}${Number(group.total) > MOST_NAMED ? ' …' : ''}`
}

export function cadCheck(body: Row): Layout | null {
  const check = body.status === 'checked' && isRecord(body.check) ? body.check : null
  const report = check && isRecord(check.report) ? check.report : null
  if (!check || !report) return null
  const subjects = recordsIn(report.subjects)
  const sections: Section[] = subjects.flatMap((subject) => {
    const readings = recordsIn(subject.readings).map((group) => ({ ...group, names: elementsIn(group) }))
    const missing = recordsIn(subject.missing)
    return [
      ...(readings.length > 0 ? [table(readings, READING_COLUMNS, `${String(subject.titleDe)}: what the model says`).section] : []),
      ...(missing.length > 0 ? [table(missing, [plainColumn('property', 'path'), plainColumn('elements')], `${String(subject.titleDe)}: missing in the model`).section] : []),
    ]
  })
  return {
    noun: 'subjects',
    rows: subjects,
    columns: [plainColumn('rule', 'ruleId'), plainColumn('title', 'titleDe'), plainColumn('with a value', 'read'), plainColumn('without', 'unread')],
    head: [`Read ${String(check.cadProjectName)} as it was open at ${String(check.checkedAt)}: ${String(report.elementCount)} elements.`],
    facts: [...coverageFacts(report.coverage), ...(report.truncated === true ? ['the model was larger than the check reads; the rest was not read'] : [])],
    sections,
    notes: ['These are values, not verdicts: find the requirement that binds at the site with knowledge-search, judge each value against its passage and cite it.'],
  }
}

const STORY_COLUMNS = [plainColumn('story', 'index'), plainColumn('name'), plainColumn('elevation [m]', 'elevation')]

function overview(body: Row): Layout | null {
  if (!isRecord(body.elementCounts) || !Array.isArray(body.stories)) return null
  const layers = recordsIn(body.layers)
  const used = layers.filter(({ elements }) => typeof elements === 'number' && elements > 0)
  const empty = layers.filter((layer) => !used.includes(layer))
  const choices = isRecord(body.choices) ? Object.entries(body.choices) : []
  const selection = isRecord(body.selection) ? body.selection : {}
  const selected = recordsIn(selection.rows)
  return {
    noun: 'stories',
    rows: recordsIn(body.stories),
    columns: STORY_COLUMNS,
    head: [`Open model ${quotedWord(String(body.projectName))}.`],
    facts: [
      `elements: ${Object.entries(body.elementCounts).map(([type, count]) => `${type} ${String(count)}`).join(', ')}`,
      ...composites(body),
      ...(used.length > 0 ? [`layers with elements (${used.length}): ${used.map(({ name, elements }) => `${quotedWord(String(name))} ${String(elements)}`).join(', ')}`] : []),
      ...listed('empty layers', empty.map(({ name }) => name)),
      ...listed('zone categories', body.zoneCategories),
      ...choices.flatMap(([key, options]) => listed(key, options)),
      `selected: ${String(selection.count ?? 0)}`,
    ],
    sections: selected.length > 0 ? [part(selected, ELEMENT_COLUMNS, 'Selected now')] : [],
  }
}

const PROPERTY_COLUMNS = [
  plainColumn('key'),
  plainColumn('label'),
  plainColumn('type'),
  plainColumn('unit'),
  column('set', (row) => (row.editable !== true ? 'read-only' : row.calculated === true ? 'yes, replaces a formula' : 'yes'), 'editable'),
  column('options', (row) => namesOf(row.options)),
]

function properties(body: Row): Layout | null {
  if (!Array.isArray(body.properties)) return null
  return {
    noun: 'properties',
    rows: recordsIn(body.properties),
    columns: PROPERTY_COLUMNS,
    ...(typeof body.total === 'number' ? { total: body.total } : {}),
  }
}

function commands(body: Row): Layout | null {
  if (!Array.isArray(body.commands)) return null
  return {
    noun: 'commands',
    rows: recordsIn(body.commands),
    columns: [plainColumn('name'), plainColumn('access'), column('rehearsed', (row) => (row.rehearsed === false ? 'no' : undefined)), plainColumn('description')],
    notes: [
      '`read` and `screen`, which changes only what the person sees, run with `view: call`; `change` as a step of a preview. `refused` cannot run, for the reason given.',
      ...(recordsIn(body.commands).some(({ rehearsed }) => rehearsed === false) ? ['`rehearsed: no`: Archicad cannot try it out before. Give its step a `note` for the person.'] : []),
    ],
  }
}

const MODEL_COLUMNS = [
  plainColumn('name', 'projectName'),
  plainColumn('projectKey'),
  column('selected', (row) => (isRecord(row.selection) ? row.selection.count : undefined), 'selection'),
  plainColumn('warning'),
]
const HISTORY_COLUMNS = [
  plainColumn('changeId', 'id'),
  plainColumn('title'),
  plainColumn('status'),
  column('sets', (row) => setsOf(recordsIn(row.changes).filter((one) => !isComputed(one))), 'changes'),
  plainColumn('created', 'createdAt'),
]
const MAX_SETS = 3

function setsOf(changes: readonly Row[]): string {
  const counted = new Map<string, number>()
  for (const { action, field, after } of changes) {
    const said = isEmpty(field) ? String(action) : `${String(field)} = ${String(valueOf(after))}`
    counted.set(said, (counted.get(said) ?? 0) + 1)
  }
  const sets = [...counted].map(([said, count]) => `${count} × ${said}`)
  return [...sets.slice(0, MAX_SETS), ...(sets.length > MAX_SETS ? [`${sets.length - MAX_SETS} more`] : [])].join(', ')
}

function status(body: Row): Layout | null {
  if (!Array.isArray(body.models) || !Array.isArray(body.unlinked) || !Array.isArray(body.changes)) return null
  const [unlinked, changes] = [recordsIn(body.unlinked), recordsIn(body.changes)]
  const check = isRecord(body.check) ? body.check : null
  return {
    noun: 'open models of this project',
    rows: recordsIn(body.models),
    columns: MODEL_COLUMNS,
    facts: check ? [`last check: ${String(check.checkedAt)}${check.changedSince === true ? ', the model changed since' : ''}`] : [],
    sections: [
      ...(unlinked.length > 0 ? [part(unlinked, MODEL_COLUMNS, 'Open, linked to no project')] : []),
      ...(changes.length > 0 ? [part(changes, HISTORY_COLUMNS, 'Changes of earlier questions')] : []),
    ],
    notes: changes.length > 0 ? ['An earlier preview answers what the person asks now only when it sets the same values on the same elements. Otherwise make a new one.'] : [],
  }
}

export function cadRead(body: Row): Layout | null {
  if (Array.isArray(body.rows) && Array.isArray(body.columns) && Array.isArray(body.unknownColumns)) return elements(body)
  return cadChange(body) ?? cadCheck(body) ?? overview(body) ?? properties(body) ?? commands(body) ?? status(body)
}

const placeOf = (window: unknown): string => (window === 'plan' ? ', in the floor plan' : window === '3d' ? ', in the 3D window' : '')

const countIn = (value: unknown): number => (typeof value === 'number' ? value : 0)

function foundAndNotShown(body: Row): string[] {
  const stories = isRecord(body.onOtherStories) ? Object.entries(body.onOtherStories) : []
  const onStories = stories.reduce((sum, [, count]) => sum + countIn(count), 0)
  const rest = countIn(body.found) - countIn(body.shown) - onStories
  return [
    ...(stories.length > 0 ? [`not shown, on stories other than the one open: ${stories.map(([story, count]) => `${String(count)} on story ${story}`).join(', ')}`] : []),
    ...(rest > 0 ? [`not shown, hidden, cut away or outside this window: ${String(rest)}`] : []),
  ]
}

const matchedNothing = (colors: unknown): string[] =>
  Array.isArray(colors) ? colors.map((color) => `No element matches the group in ${String(color)}, so this color is nowhere in the model.`) : []

const howItEnds = (button: unknown): string[] =>
  typeof button === 'string' && button.trim() ? [`The highlight stays until the person presses "${button.trim()}", or the next highlight replaces it.`] : []

export function cadShow(body: Row): Layout | null {
  if (typeof body.shown !== 'number') return null
  const missing = Array.isArray(body.notFound) ? body.notFound : []
  const found = typeof body.found === 'number' && body.found !== body.shown ? `, of ${String(body.found)} found` : ''
  return {
    noun: 'elements not found',
    rows: missing.map((id) => ({ id })),
    columns: [plainColumn('id')],
    head: [`Shown in Archicad${placeOf(body.window)}: ${body.shown} ${body.shown === 1 ? 'element' : 'elements'}${found}.`],
    facts: [...missedWithoutValue(body), ...matchedNothing(body.matchedNothing), ...foundAndNotShown(body), ...howItEnds(body.endedBy)],
  }
}
