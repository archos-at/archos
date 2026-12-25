import { isRecord } from '../json-record'
import { isEmpty, type Row } from './cell'
import { type Chosen, at, column, titled } from './layout'
import { moreFollow } from './shape'
import { recordsIn } from './table'

const OTHER_BUILDINGS = 'On the office shelf, models of other buildings, not of this project'

export const bimModels: Chosen = (body) => {
  if (!Array.isArray(body.models)) return null
  const models = recordsIn(body.models)
  const office = models.filter((model) => model.shelf === 'office')
  if (office.length === 0) return null
  const own = models.filter((model) => model.shelf !== 'office')
  const columns = [...new Set(models.flatMap((model) => Object.keys(model)))].map((key) => column(key))
  const count = own.length === 1 ? '1 model of this project.' : `${own.length} models of this project.`
  return {
    noun: 'models',
    rows: own,
    columns,
    more: moreFollow(body),
    head: [own.length === 0 ? 'This project has no model of its own.' : count],
    sections: [titled(office, columns, OTHER_BUILDINGS)],
  }
}

const DEFINED_BY_THE_STANDARD = /^(Pset|Qto)_/

const setsOf = (element: unknown, key: 'properties' | 'quantities'): Row => {
  const sets = at(element, key)
  return isRecord(sets) ? sets : {}
}

const only = (sets: Row, wanted: (name: string) => boolean): Row => Object.fromEntries(Object.entries(sets).filter(([name]) => wanted(name)))

const askedSets = (input: unknown): ReadonlySet<string> => {
  const sets = at(input, 'sets') ?? at(at(input, 'body'), 'sets')
  return new Set(Array.isArray(sets) ? sets.filter((name): name is string => typeof name === 'string') : [])
}

const ELEMENT_FIELDS: readonly (readonly [label: string, key: string])[] = [
  ['globalId', 'globalId'],
  ['type', 'ifcType'],
  ['kind', 'predefinedType'],
  ['name', 'name'],
  ['typeName', 'typeName'],
  ['objectType', 'objectType'],
  ['description', 'description'],
  ['tag', 'tag'],
  ['storey', 'storeyName'],
  ['in', 'containerName'],
  ['materials', 'materials'],
  ['classifications', 'classifications'],
]

const ROW_PLUMBING = ['id', 'modelId', 'organizationId', 'expressId', 'containerKind', 'containerGlobalId', 'containerName', 'storeyGlobalId', 'searchKeys']

const modelRead = (model: unknown): string | undefined =>
  isRecord(model) ? `Model ${String(model.filename)}: id ${String(model.id)}, ${String(model.schema)}, ${String(model.elementCount)} elements.` : undefined

const unitsOf = (units: unknown): string | undefined =>
  isRecord(units) ? `units: ${Object.entries(units).map(([name, unit]) => `${name} ${String(unit)}`).join(', ')}` : undefined

export const bimElement: Chosen = (body, call) => {
  const element = body.element
  if (body.op !== 'element' || !isRecord(element)) return null
  const asked = askedSets(call.input)
  const properties = setsOf(element, 'properties')
  const shown = (name: string): boolean => DEFINED_BY_THE_STANDARD.test(name) || asked.has(name)
  const rest = Object.keys(properties).filter((name) => !shown(name))
  const fields = ELEMENT_FIELDS.map(([label, key]) => column(label, key, () => (key === 'containerName' && element[key] === element.storeyName ? undefined : element[key])))
  const sets = [
    column('sizes', 'quantities', () => only(setsOf(element, 'quantities'), () => true)),
    column('properties', 'properties', () => only(properties, shown)),
  ]
  return {
    noun: 'elements',
    record: true,
    rows: [element],
    columns: [...[...fields, ...sets].filter((each) => !isEmpty(each.of(element))), column('internal', ROW_PLUMBING, () => undefined)],
    head: [String(body.summary || 'Element.')],
    facts: [modelRead(body.model), unitsOf(body.units), body.caveat].flatMap((value) => (typeof value === 'string' && value !== '' ? [value] : [])),
    notes: rest.length > 0 ? [`Other property sets, from the authoring software (${rest.length}): ${rest.join(', ')}. To read some, repeat with sets: [their names].`] : [],
  }
}
