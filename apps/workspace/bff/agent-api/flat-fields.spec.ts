/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AGENT_OPERATIONS, DOOR_OPERATIONS, doorCallOf, findDoorOperation, variantOfRoute } from './catalog'
import { flatInputSchemaOf, flatVariantSchemaOf } from './discovery-input-schema'
import { fieldDescription } from './field-description'
import { PROJECT_ID, SLOTS, type Slot, flatFieldsOf, flatNameOf, laidFlat, placeFields, slotFieldsOf } from './flat-input'
import { faultsOf } from './input-faults'
import { isIdField, sourceWords } from './id-sources'
import { describedWords } from './input-words'
import { withConversationOrigin } from './operation-origin'
import type { OperationInput } from './dispatch'
import type { AgentOperation } from './operation'
import { agentOrganizationMemorySchema, agentProjectMemorySchema } from '@/lib/projects/agent-memory'
import { SHELF_WORD } from './shelf-word'

const SAID_BY_THE_SHELF = new Set(['id', 'scope', 'projectId'])

const routes = AGENT_OPERATIONS.map((op): [string, AgentOperation] => [op.name, op])

const keysOf = (op: AgentOperation) =>
  SLOTS.flatMap((slot) => [...(slotFieldsOf(op, slot)?.known.keys() ?? [])].map((key) => ({ slot, key, flat: flatNameOf(op, slot, key) })))

const typesOf = (query: z.ZodType, io: 'input' | 'output') =>
  Object.entries(z.toJSONSchema(query, { io, unrepresentable: 'any' }).properties ?? {}).map(([key, field]) => [key, typeof field === 'object' ? field.type : undefined] as const)

describe('a query field is described as what it takes', () => {
  it('no text is shown as a list: keep it a string in the schema and split it where it is used', () => {
    const misread = AGENT_OPERATIONS.flatMap(({ name, query }) => {
      if (!query) return []
      const taken = new Map(typesOf(query, 'input'))
      return typesOf(query, 'output').flatMap(([key, shown]) => (shown === 'array' && taken.get(key) === 'string' ? [`${name}: ${key}`] : []))
    })
    expect(misread).toEqual([])
  })
})

describe('every field has one flat name', () => {
  it('no two fields of one operation share a flat name; give the second one a name in the operation’s `flatNames`', () => {
    const shared = routes.flatMap(([name, op]) => {
      const flat = keysOf(op).map((field) => field.flat)
      return flat.filter((field, index) => flat.indexOf(field) !== index).map((field) => `${name}: ${field}`)
    })
    expect(shared).toEqual([])
  })

  it('no field takes a word that the top of `input` keeps for itself', () => {
    const taken = routes.flatMap(([name, op]) => {
      const of = variantOfRoute(name)
      const door = findDoorOperation(doorCallOf(name).name)
      const discriminator = of && door && 'discriminator' in door ? [door.discriminator] : []
      const kept = new Set(['params', 'idempotencyKey', ...(of?.shelf ? [SHELF_WORD] : []), ...discriminator])
      return keysOf(op).flatMap(({ flat }) => (kept.has(flat) ? [`${name}: ${flat}`] : []))
    })
    expect(taken).toEqual([])
  })

  it('a renamed field names a field the operation has', () => {
    const dangling = routes.flatMap(([name, op]) =>
      Object.keys(op.flatNames ?? {}).flatMap((path) => (keysOf(op).some(({ slot, key }) => `${slot}.${key}` === path) ? [] : [`${name}: ${path}`])),
    )
    expect(dangling).toEqual([])
  })
})

describe('a project goes by one name', () => {
  const saysProject = (op: AgentOperation, slot: Slot, key: string): boolean => {
    const schema = op[slot]
    return schema !== undefined && /^the project(?:’s)? id\b/i.test(fieldDescription(schema, [key]) ?? '')
  }

  it('no operation asks for a project’s id under another name than projectId', () => {
    const asked = routes.flatMap(([name, op]) =>
      keysOf(op).flatMap(({ slot, key, flat }) => (saysProject(op, slot, key) ? [{ name, flat }] : [])),
    )
    expect(asked.length).toBeGreaterThan(50)
    expect(asked.filter(({ flat }) => flat !== PROJECT_ID)).toEqual([])
  })

  it('no description calls a project’s id anything else', () => {
    const texts = [...AGENT_OPERATIONS, ...DOOR_OPERATIONS].map(({ name, description }) => ({ name, description }))
    expect(texts.filter(({ description }) => /`id`,? (?:a project|from project-list)|project \(`id`\)/.test(description)).map(({ name }) => name)).toEqual([])
  })

  it('takes the names a call used before', () => {
    const [members, search] = ['project-member-add', 'workspace-search'].map((name) => AGENT_OPERATIONS.find((op) => op.name === name))
    if (!members || !search) throw new Error('both operations exist')
    expect(placeFields(members, { id: 'p1', userId: 'u1', role: 'viewer' })).toEqual(placeFields(members, { projectId: 'p1', userId: 'u1', role: 'viewer' }))
    expect(placeFields(search, { text: 'fire door' })).toEqual(placeFields(search, { query: 'fire door' }))
  })
})

describe('the nested form and the flat form are one call', () => {
  it.each(routes)('%s', (_name, op) => {
    const nested: Record<string, Record<string, unknown>> = {}
    for (const { slot, key, flat } of keysOf(op)) nested[slot] = { ...nested[slot], [key]: `value of ${flat}` }
    const flat = laidFlat(op, nested)
    expect(flat).not.toBeNull()
    expect(placeFields(op, flat ?? {})).toEqual({ input: nested })
    expect(placeFields(op, nested)).toEqual({ input: nested })
  })
})

describe('what describe-operation shows', () => {
  it('is flat, and names exactly the fields the call takes', () => {
    const wrong = routes.flatMap(([name, op]) => {
      const door = findDoorOperation(doorCallOf(name).name)
      const of = variantOfRoute(name)
      const schema = door && of && 'discriminator' in door ? flatVariantSchemaOf(door, of.variant) : flatInputSchemaOf(op)
      const shown = new Set(Object.keys((schema.properties ?? {}) as object))
      const missing = [...flatFieldsOf(op).known.keys()].filter((field) => !shown.has(field) && !(shown.has(SHELF_WORD) && SAID_BY_THE_SHELF.has(field)))
      return missing.length > 0 ? [`${name}: ${missing.join(', ')}`] : []
    })
    expect(wrong).toEqual([])
  })
})

describe('an id that is missing', () => {
  it('has a call that gives it: its description names one, or `id-sources.ts` does', () => {
    const unsourced = routes.flatMap(([name, op]) =>
      [...flatFieldsOf(op).known].flatMap(([field, { required, schemas }]) => {
        if (!required || !isIdField(field)) return []
        const described = describedWords(schemas)
        const named = /\b[a-z]+(?:-[a-z]+)+\b/.test(described)
        return named || sourceWords(doorCallOf(name).name, field, described) ? [] : [`${name}: ${field} (${described})`]
      }),
    )
    expect(unsourced).toEqual([])
  })
})

describe('the conversation the door stamps on a write', () => {
  it.each(['diagram-file', 'document-upload'])('is a field %s takes', (name) => {
    const op = AGENT_OPERATIONS.find((candidate) => candidate.name === name) as AgentOperation
    const stamped = withConversationOrigin(op, {}, 's_1')
    expect(faultsOf(op, stamped).filter(({ kind }) => kind === 'unknown')).toEqual([])
  })
})

describe('a field the route takes and the door does not show', () => {
  const note = AGENT_OPERATIONS.find(({ name }) => name === 'memory-note-create') as AgentOperation

  it.each([
    ['a project note', { scope: 'project', projectId: '11111111-1111-4111-8111-111111111111' }, agentProjectMemorySchema],
    ['an organization note', { scope: 'organization' }, agentOrganizationMemorySchema],
  ])('is accepted on %s from the agent, and no other is', (_name, scope, schema) => {
    const shown = { ...scope, kind: 'decision', content: 'x' }
    for (const field of Object.keys(schema.shape)) {
      const { input } = placeFields(note, { ...shown, [field]: 'x' }) as { input: OperationInput }
      expect(faultsOf(note, input).filter(({ kind }) => kind === 'unknown'), field).toEqual([])
    }
    expect(faultsOf(note, { body: { ...shown, importance: 1 } })).toMatchObject([{ kind: 'unknown', path: ['importance'] }])
  })
})
