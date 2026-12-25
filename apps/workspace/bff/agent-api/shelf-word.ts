import { isUuid } from '@/lib/ids'
import { OFFICE_SHELF, PERSONAL_SHELF, type ShelfSelector } from './operation'

export const SHELF_WORD = 'shelf'

export function shelfChoices(personal = true): string {
  const own = personal ? `, "${PERSONAL_SHELF}" for the caller’s own shelf` : ''
  return `"${OFFICE_SHELF}" for the office shelf${own}, or a project id from project-list`
}

export function shelfMeaning(personal = true): string {
  return `${shelfChoices(personal)}${personal ? ', which only its owner reaches' : ''}`
}

export function shelfRefusalText(subject: string, given?: unknown, personal = true): string {
  const said = given === undefined ? 'needs' : `got ${JSON.stringify(given)} for`
  return `${subject} ${said} ${SHELF_WORD}: ${shelfChoices(personal)}. project-list lists the projects.`
}

export function twoShelves(subject: string, shelf: string, other: string): string {
  return `${subject} got ${SHELF_WORD} ${JSON.stringify(shelf)} and ${other}: name the shelf once, with ${SHELF_WORD}.`
}

export function isShelfValue(value: unknown): value is string {
  return typeof value === 'string' && ([OFFICE_SHELF, PERSONAL_SHELF].includes(value.trim()) || isUuid(value.trim()))
}

export function withProjectAsShelf(given: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const { projectId, ...rest } = given
  return given[SHELF_WORD] === 'project' && projectId !== undefined ? { ...rest, [SHELF_WORD]: projectId } : given
}

interface Slotted {
  query?: Record<string, unknown>
  body?: unknown
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {}
}

function selectorSlot(input: Slotted, where: ShelfSelector['in']): Record<string, unknown> {
  if (where === 'query') return record(input.query)
  const body = record(input.body)
  return where === 'body' ? body : record(body.fields)
}

function withSlot<T extends Slotted>(input: T, where: ShelfSelector['in'], slot: Record<string, unknown>): T {
  if (where === 'query') return { ...input, query: slot }
  if (where === 'body') return { ...input, body: slot }
  return { ...input, body: { ...record(input.body), fields: slot } }
}

export function oldShelfOf(input: Slotted, where: ShelfSelector['in']): string | undefined {
  const slot = selectorSlot(input, where)
  const scope = slot.scope
  if (scope === OFFICE_SHELF || scope === PERSONAL_SHELF) return scope
  return typeof slot.projectId === 'string' && slot.projectId !== '' ? slot.projectId : undefined
}

export function applyShelfWord<T extends Slotted>(
  subject: string,
  input: T,
  selector: ShelfSelector,
  given: unknown,
): T | { refusal: string } {
  const old = oldShelfOf(input, selector.in)
  if (given === undefined) {
    return old === undefined && selector.required ? { refusal: shelfRefusalText(subject) } : input
  }
  if (!isShelfValue(given)) return { refusal: shelfRefusalText(subject, given) }
  const shelf = given.trim()
  if (old !== undefined && old !== shelf) {
    return { refusal: twoShelves(subject, shelf, 'another shelf in its input') }
  }
  const { scope: _scope, projectId: _projectId, ...rest } = selectorSlot(input, selector.in)
  const own = shelf === OFFICE_SHELF || shelf === PERSONAL_SHELF
  const named = own ? { scope: shelf } : { projectId: shelf, ...(selector.scopeRequired ? { scope: 'project' } : {}) }
  return withSlot(input, selector.in, { ...rest, ...named })
}

const SHELF_VALUES_OF_SEARCH: readonly string[] = [OFFICE_SHELF, PERSONAL_SHELF, 'base', 'session', 'project', 'office']

const SEARCH_CHOICES = `${shelfChoices()}, or "base" for the shared building-law corpus (no projectId needed), or "session" for the conversation’s own files`

export function shelfWordOfSearch(name: string, args: Record<string, unknown>): { args: Record<string, unknown> } | { refusal: string } {
  const given = args[SHELF_WORD]
  if (typeof given !== 'string' || given.trim() === '' || SHELF_VALUES_OF_SEARCH.includes(given.trim())) return { args }
  const shelf = given.trim()
  if (!isUuid(shelf)) return { refusal: `${name} got ${JSON.stringify(given)} for ${SHELF_WORD}: ${SEARCH_CHOICES}.` }
  if (typeof args.projectId === 'string' && args.projectId !== '' && args.projectId !== shelf) {
    return { refusal: twoShelves(name, shelf, 'another projectId') }
  }
  return { args: { ...args, [SHELF_WORD]: 'project', projectId: shelf } }
}

const SEARCH_SHELF_SCHEMA = {
  type: 'string',
  minLength: 1,
  description: `Which shelf to read: ${SEARCH_CHOICES}. Omitted, every shelf is read.`,
}

export function withShelfSchema<T extends { properties?: Record<string, unknown> }>(schema: T): T {
  return { ...schema, properties: { ...schema.properties, shelf: SEARCH_SHELF_SCHEMA } }
}
