import { coerced, parsedJson } from './input-coerce'
import type { Fault, Path } from './input-faults'
import { type Field, type Fields, type Schema, accepts, elementOf, fieldsOf, schemasAt } from './input-fields'
import { isRecord } from './json-record'
import { foldedName, nearName, wordsOf } from './near-name'
import { describedWords, pathWords } from './input-words'

export type Flat = Record<string, unknown>

export interface RepairScene {
  readonly fields: Fields
  readonly chosen?: string
  readonly subject: string
}

export interface Repaired {
  readonly flat: Flat
  readonly advice: ReadonlyMap<string, string>
}

export const adviceKey = (path: Path): string => JSON.stringify(path)

export const goesIn = (path: Path): string => `it goes in "${pathWords(path)}"`

const SAME_MEANING: readonly (readonly string[])[] = [
  ['name', 'title', 'displayname', 'filename', 'label', 'heading', 'newname', 'newtitle'],
  ['q', 'query', 'text', 'question', 'search', 'searchterm', 'term', 'words', 'keywords'],
  ['text', 'message', 'content', 'comment', 'note', 'markdown', 'body', 'reason'],
  ['limit', 'max', 'maxresults', 'topk', 'pagesize', 'count', 'perpage'],
  ['cursor', 'nextcursor', 'after', 'pagetoken', 'nextpagetoken'],
  ['due', 'duedate', 'deadline', 'dueat', 'dueon'],
  ['assignee', 'assigneeid', 'assignedto'],
  ['user', 'userid', 'member', 'memberid', 'personid'],
  ['folder', 'folderid', 'parent', 'parentid', 'parentfolderid', 'targetfolderid', 'destination', 'destinationfolderid'],
  ['issueid', 'annotationid', 'markid'],
  ['id', 'documentid', 'document'],
  ['shelf', 'projectid'],
  ['status', 'state'],
  ['kind', 'type', 'category'],
  ['role', 'permission', 'level'],
  ['description', 'summary', 'details'],
  ['exact', 'quote', 'quotation', 'text'],
  ['prompt', 'instructions', 'instruction', 'task'],
]

const SHELF_NAMES: ReadonlySet<string> = new Set(['shelf', 'project', 'projectid', 'scope'])

const SLOT_NAMES: ReadonlySet<string> = new Set(['params', 'query', 'body'])

const isIdName = (name: string): boolean => /(^id$|Ids?$|_ids?$)/.test(name)

function holderAt(flat: Flat, path: Path): unknown {
  return path.reduce<unknown>(
    (held, step) => (typeof held === 'object' && held !== null && Object.hasOwn(held, step) ? (held as Flat)[String(step)] : undefined),
    flat,
  )
}

function schemasOfPath(fields: Fields, flat: Flat, path: Path): readonly Schema[] {
  const [first, ...rest] = path
  const field = fields.known.get(String(first))
  return (field?.schemas ?? []).flatMap((schema) => schemasAt(schema, rest, flat[String(first)]))
}

function fieldsAt(scene: RepairScene, flat: Flat, path: Path): Fields | null {
  if (path.length === 0) return scene.fields
  const held = holderAt(flat, path)
  return schemasOfPath(scene.fields, flat, path).map((schema) => fieldsOf(schema, held)).find((fields) => fields !== null) ?? null
}

function fitted(field: Field, value: unknown): unknown {
  return field.schemas.map((schema) => coerced(schema, value)).find((candidate) => candidate !== undefined)
}

function sameMeaning(key: string, names: readonly string[]): string[] {
  const groups = SAME_MEANING.filter((group) => group.includes(foldedName(key)))
  return names.filter((name) => groups.some((group) => group.includes(foldedName(name))))
}

const TURNS_THE_MEANING: ReadonlySet<string> = new Set(['source', 'from', 'exclude', 'excluded', 'excluding', 'not', 'without', 'before', 'after', 'old', 'previous'])

const nounsOf = (name: string): string[] => wordsOf(name).filter((word) => word !== 'id')

/** An id that does not say of what it is one: of the thing the operation is about, never of the project or person a list may be narrowed to. */
function placesForABareId(free: ReadonlyMap<string, Field>, subject: string): string[] {
  const about = wordsOf(subject)
  const ofTheSubject = (name: string): boolean => nounsOf(name).length > 0 && nounsOf(name).every((noun) => about.includes(noun))
  const ids = [...free].filter(([name]) => isIdName(name))
  const others = [...free].filter(([name, field]) => !isIdName(name) && ofTheSubject(name) && wordsOf(describedWords(field.schemas)).includes('id'))
  const rounds = [ids.filter(([name]) => ofTheSubject(name)), ids.filter(([, field]) => field.required), others]
  return (rounds.find((round) => round.length > 0) ?? []).map(([name]) => name)
}

function sharedWords(key: string, names: readonly string[]): string[] {
  const given = wordsOf(key)
  return names.filter((name) => {
    const words = wordsOf(name)
    return (
      given.every((word) => words.includes(word)) ||
      (words.every((word) => given.includes(word)) && !given.some((word) => TURNS_THE_MEANING.has(word) && !words.includes(word)))
    )
  })
}

function namesTheSubject(key: string, field: Field, subject: string): boolean {
  const noun = nounsOf(key)
  const about = wordsOf(`${subject} ${describedWords(field.schemas)}`)
  return noun.length > 0 && noun.every((word) => about.includes(word))
}

function onlyOneLeft(key: string, free: ReadonlyMap<string, Field>, unknowns: number): string[] {
  const missing = [...free].filter(([, field]) => field.required).map(([name]) => name)
  return unknowns === 1 && missing.length === 1 && !isIdName(key) && !isIdName(missing[0] as string) ? missing : []
}

function targetFor(key: string, value: unknown, free: ReadonlyMap<string, Field>, unknowns: number, subject: string): string | undefined {
  const fits = (names: readonly string[]): string[] =>
    names.filter((name) => {
      const field = free.get(name) as Field
      if (name === 'id' && !namesTheSubject(key, field, subject)) return false
      return isIdName(name) === isIdName(key) || typeof value !== 'string' || !isIdName(name) || looksLikeId(value)
        ? fitted(field, value) !== undefined
        : false
    })
  const names = [...free.keys()]
  const near = nearName(key, names)
  const rounds = [near === undefined ? [] : [near], sameMeaning(key, names), isIdName(key) && free.has('id') ? ['id'] : [], nounsOf(key).length === 0 ? placesForABareId(free, subject) : sharedWords(key, names), onlyOneLeft(key, free, unknowns)]
  for (const round of rounds) {
    const left = fits(round)
    if (left.length === 1) return left[0]
    const needed = left.filter((name) => free.get(name)?.required)
    if (needed.length === 1) return needed[0]
    if (left.length > 1) return undefined
  }
  return undefined
}

const looksLikeId = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value) || /^s_[0-9a-f_]+$/i.test(value)

function containerOf(key: string, fields: Fields, holder: Flat): Path | undefined {
  const found = [...fields.known].flatMap(([name, field]): Path[] => {
    const held = holder[name]
    return field.schemas.flatMap((schema): Path[] => {
      const element = elementOf(schema)
      const listed = Array.isArray(held) && held.length === 1 && isRecord(held[0]) ? held[0] : undefined
      if (element) {
        const inner = held === undefined || listed ? nearName(key, [...(fieldsOf(element)?.known.keys() ?? [])]) : undefined
        return inner !== undefined && listed?.[inner] === undefined ? [[name, 0, inner]] : []
      }
      const inner = held === undefined || isRecord(held) ? nearName(key, [...(fieldsOf(schema, held)?.known.keys() ?? [])]) : undefined
      return inner !== undefined && (held as Flat | undefined)?.[inner] === undefined ? [[name, inner]] : []
    })
  })
  return found.length === 1 ? found[0] : undefined
}

function withValueAt(held: unknown, [step, ...rest]: Path, value: unknown): unknown {
  if (step === undefined) return value
  if (Array.isArray(held) || typeof step === 'number') {
    const list: unknown[] = Array.isArray(held) ? [...held] : []
    const index = Number(step)
    list[index] = withValueAt(list[index], rest, value)
    return list
  }
  const fields = isRecord(held) ? held : {}
  return { ...fields, [step]: withValueAt(Object.hasOwn(fields, step) ? fields[step] : undefined, rest, value) }
}

function setAt(flat: Flat, [name, ...rest]: Path, value: unknown): void {
  if (typeof name === 'string') flat[name] = withValueAt(Object.hasOwn(flat, name) ? flat[name] : undefined, rest, value)
}

function dropAt(flat: Flat, path: Path): void {
  const holder = holderAt(flat, path.slice(0, -1))
  if (isRecord(holder)) delete holder[String(path.at(-1))]
}

function saysNothingNew(key: string, value: unknown, scene: RepairScene, flat: Flat): boolean {
  if (value === null || value === '') return true
  if (scene.chosen !== undefined) {
    const stem = foldedName(scene.chosen).replace(/e$/, '')
    if (value === scene.chosen || (value === true && foldedName(key).startsWith(stem))) return true
  }
  return SHELF_NAMES.has(foldedName(key)) && typeof flat.id === 'string' && !['shelf', 'projectId'].some((name) => scene.fields.known.has(name))
}

function movedUp(key: string, value: unknown, path: Path, scene: RepairScene, flat: Flat): Path | undefined {
  if (path.length < 2) return undefined
  const name = nearName(key, [...scene.fields.known.keys()])
  const field = name === undefined ? undefined : scene.fields.known.get(name)
  return name !== undefined && field && flat[name] === undefined && fitted(field, value) !== undefined ? [name] : undefined
}

function repairUnknown(scene: RepairScene, flat: Flat, fault: Fault, unknowns: number): string | null {
  const key = String(fault.path.at(-1))
  const parent = fault.path.slice(0, -1)
  const holder = holderAt(flat, parent)
  const fields = fieldsAt(scene, flat, parent)
  if (!fields || !isRecord(holder)) return null
  const value = holder[key]
  const written = parent.length === 0 && SLOT_NAMES.has(key) && typeof value === 'string' ? parsedJson(value) : undefined
  if (isRecord(written)) {
    dropAt(flat, fault.path)
    Object.assign(flat, { ...written, ...flat })
    return 'its fields go at the top of input, not as text'
  }
  const free = new Map([...fields.known].filter(([name]) => holder[name] === undefined))
  const target = targetFor(key, value, free, unknowns, scene.subject)
  const inside = target === undefined ? containerOf(key, fields, holder) : undefined
  const path = target !== undefined ? [...parent, target] : inside ? [...parent, ...inside] : movedUp(key, value, fault.path, scene, flat)
  if (path) {
    dropAt(flat, fault.path)
    setAt(flat, path, target === undefined ? value : fitted(free.get(target) as Field, value))
    return goesIn(path)
  }
  if (!saysNothingNew(key, value, scene, flat)) return null
  dropAt(flat, fault.path)
  return 'leave it out'
}

function repairWrong(flat: Flat, fault: Fault): string | null {
  if (fault.path.length === 0) return null
  const value = holderAt(flat, fault.path)
  const better = fault.schemas.map((schema) => coerced(schema, value)).find((candidate) => candidate !== undefined)
  if (better !== undefined) {
    setAt(flat, fault.path, better)
    return ''
  }
  if ((value === null || value === '') && fault.schemas.some((schema) => accepts(schema, undefined))) {
    dropAt(flat, fault.path)
    return 'leave it out when there is none'
  }
  return null
}

export function repairOnce(scene: RepairScene, given: Flat, faults: readonly Fault[]): Repaired | null {
  const flat = structuredClone(given)
  const advice = new Map<string, string>()
  const unknowns = faults.filter((fault) => fault.kind === 'unknown').length
  let repaired = faults.some((fault) => fault.kind === 'misplaced')
  for (const fault of faults) {
    const said = fault.kind === 'unknown' ? repairUnknown(scene, flat, fault, unknowns) : fault.kind === 'wrong' ? repairWrong(flat, fault) : null
    if (said === null) continue
    repaired = true
    advice.set(adviceKey(fault.path), said)
  }
  return repaired ? { flat, advice } : null
}
