/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { BACKEND_OPERATIONS } from './backend-operations'
import { backendReadAsMeant } from './backend-input'
import { judged } from './call-repair'
import { DOOR_OPERATIONS } from './catalog'
import { readAsMeant } from './first-guess'
import { flatFieldsOf } from './flat-input'
import { choicesOf } from './input-coerce'
import { type Schema, accepts } from './input-fields'
import { type AgentOperation, type DoorOperation, OFFICE_SHELF, PERSONAL_SHELF, annotationsOf, isMerged, variantRoutesOf } from './operation'
import type { AgentPrincipal } from './principal'

type Call = Record<string, unknown>

const UUID = '11111111-1111-4111-8111-111111111111'
const SAMPLES: readonly unknown[] = [UUID, 's_66666666_6666_4666_8666_666666666666', '2026-01-01', 'x', 1, true, [UUID], ['x']]

/** What a sample of the right type does not reach: a value the field's own rule asks for. */
const NEEDED: Readonly<Record<string, Call>> = {
  'project-consistency-check': { freeText: [{ field: 'site', value: 'x' }] },
  'server-files-keep-plan': { folder: '/server/2024 School' },
  'server-file-get': { path: '/server/2024 School/Plan.pdf' },
  'document-measure': { operation: 'rooms_detected' },
  'office-shelf-folder-list': { shelf: OFFICE_SHELF },
  'office-shelf-folder-bin-list': { shelf: OFFICE_SHELF },
  'office-shelf-root-sort-get': { shelf: OFFICE_SHELF },
  'personal-shelf-folder-list': { shelf: PERSONAL_SHELF },
  'personal-shelf-folder-bin-list': { shelf: PERSONAL_SHELF },
  'base-knowledge-edition-as-of': { asOf: '2026-01-01' },
  'citation-format': { items: [{ title: 'x' }] },
  'design-system-check': { design: {} },
  'design-system-draft-preview': { design: {} },
  'design-system-import': { files: [{ documentId: UUID }] },
  'passage-similar-search': { document: { kind: 'stored', documentId: UUID }, passage: { text: 'a stair of two metres', cited: false } },
  'passage-check': { quotes: [{ quote: 'a stair', documentId: UUID }] },
  'platform-knowledge-release-export': { countryId: 'XX' },
  'platform-knowledge-source-test': { sourceKey: 'xa-gazette' },
  'cad-change-preview': { properties: [{ guid: UUID, property: 'x', value: 'x' }] },
}

const principal = { actor: 'external_agent', credential: 'person', session: { permissions: [], featureFlags: [] }, scopes: [] } as unknown as AgentPrincipal

const routesOf = (op: DoorOperation): readonly AgentOperation[] => (isMerged(op) ? variantRoutesOf(op) : [op])

const sampleOf = (schemas: readonly Schema[]): unknown =>
  [...schemas.flatMap(choicesOf), ...SAMPLES].find((value) => schemas.some((schema) => accepts(schema, value)))

const spelled = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '')

const wordsIn = (value: unknown): string => String(value).split(/[ _-]|(?<=[a-z])(?=[A-Z])/).join(' ').toLowerCase()

const kindOfName = (name: string): string | undefined => (name === 'shelf' ? 'project' : name === 'document' ? name : /^([a-z]+)(?:Id|_id)$/.exec(name)?.[1])

const kindOnRoute = (route: AgentOperation, name: string): string | undefined =>
  name === 'id' ? /\/([a-z]+)s\/\[id\]/.exec(route.path)?.[1] : kindOfName(name)

const sameRecord = (route: AgentOperation, written: string, ran: string): boolean =>
  spelled(written) === spelled(ran) || (written === 'id' ? kindOnRoute(route, ran) === 'document' : kindOfName(written) !== undefined && kindOfName(written) === kindOnRoute(route, ran))

/** Why what ran is neither the call as written nor a spelling of it; null when it is. */
function strayedFrom(written: Call, ran: Call, route: AgentOperation, word: string | undefined, fallback: string | undefined): string | null {
  const added = Object.keys(ran).filter((key) => !(key in written))
  for (const [key, value] of Object.entries(written)) {
    const to = key in ran ? key : added.find((name) => sameRecord(route, key, name))
    if (to === undefined) return `"${key}" was dropped`
    if (to !== key) added.splice(added.indexOf(to), 1)
    if (JSON.stringify(ran[to]) !== JSON.stringify(value) && wordsIn(ran[to]) !== wordsIn(value)) return `"${key}" ${JSON.stringify(value)} ran as ${JSON.stringify(ran[to])}`
  }
  const unasked = added.filter((key) => !(key === word && ran[key] === fallback))
  return unasked.length > 0 ? `added ${unasked.join(', ')}` : null
}

interface Read {
  readonly op: DoorOperation
  readonly route: AgentOperation
  readonly call: Call
}

function readsOf(op: DoorOperation): Read[] {
  const variants: (string | undefined)[] = isMerged(op) ? Object.keys(op.variants) : [undefined]
  return variants.flatMap((variant) =>
    routesOf(op).flatMap((route): Read[] => {
      if (!annotationsOf(route).readOnlyHint) return []
      const call: Call = Object.fromEntries(
        [...flatFieldsOf(route).known].filter(([, field]) => field.required).map(([name, field]) => [name, sampleOf(field.schemas)]),
      )
      if (isMerged(op) && variant !== undefined) call[op.discriminator] = variant
      if (route.shelfSelector) {
        delete call.projectId
        delete call.scope
        call.shelf = UUID
      }
      Object.assign(call, NEEDED[route.name])
      const result = judged(op, call)
      return 'route' in result && result.route === route && result.faults.length === 0 ? [{ op, route, call }] : []
    }),
  )
}

const DOORS = DOOR_OPERATIONS as readonly DoorOperation[]
const READS = DOORS.flatMap(readsOf)
const ALL_ROUTES = DOORS.flatMap(routesOf)

const ID_NAMES = [
  ...new Set([
    'id',
    'document',
    'shelf',
    'compareDocumentId',
    'issueId',
    ...ALL_ROUTES.flatMap((route) => [...flatFieldsOf(route).known.keys()].filter((name) => /(^id$|Id$|_id$)/.test(name))),
  ]),
]
const VIEWS = [...new Set(DOORS.flatMap((op) => (isMerged(op) ? Object.keys(op.variants) : [])))]

const bent = (value: string): string[] => [value.toUpperCase(), value.replaceAll('_', ' '), `!${value}`, `-${value}`, value.replace(/s$/, ''), `${value}s`, `all${value}`, `${value},other`, `${value}Now`, value.slice(0, 4)]

function guesses({ op, route, call }: Read): Call[] {
  const word = isMerged(op) ? op.discriminator : undefined
  const fields = [...flatFieldsOf(route).known]
  const values = [...new Set(routesOf(op).flatMap((other) => [...flatFieldsOf(other).known.values()].flatMap((field) => field.schemas.flatMap(choicesOf))))]
  const renamed = Object.keys(call)
    .filter((key) => ID_NAMES.includes(key))
    .flatMap((key) => {
      const { [key]: value, ...rest } = call
      return ID_NAMES.filter((name) => name !== key).map((name): Call => ({ ...rest, [name]: value }))
    })
  const beside = ID_NAMES.filter((name) => !(name in call)).map((name): Call => ({ ...call, [name]: UUID }))
  const viewed = word === undefined ? [] : [...VIEWS, ...bent(String(call[word]))].map((view): Call => ({ ...call, [word]: view }))
  const filtered = fields
    .filter(([name, field]) => name !== word && field.schemas.some((schema) => choicesOf(schema).length > 0))
    .flatMap(([name, field]) => [...values, ...field.schemas.flatMap(choicesOf).flatMap(bent)].map((value): Call => ({ ...call, [name]: value })))
  return [...renamed, ...beside, ...viewed, ...filtered]
}

describe('no read runs as something nobody wrote', () => {
  it('covers every read of the catalog', () => {
    const swept = new Set(READS.map(({ route }) => route))
    const missed = ALL_ROUTES.filter((route) => annotationsOf(route).readOnlyHint && !swept.has(route)).map((route) => route.name)
    expect([...new Set(missed)].sort()).toEqual([])
  })

  it('runs every guess as written, as a spelling of it, or not at all', () => {
    const strayed = READS.flatMap((read) =>
      guesses(read).flatMap((guess) => {
        const ran = readAsMeant(read.op, guess)
        if (ran === guess) return []
        const result = judged(read.op, ran)
        if (!('route' in result)) return [`${read.op.name}: ${JSON.stringify(guess)} ran nothing`]
        const word = isMerged(read.op) ? read.op.discriminator : undefined
        const why = strayedFrom(guess, ran, result.route, word, isMerged(read.op) ? read.op.defaultValue : undefined)
        return why ? [`${read.op.name} ${JSON.stringify(guess)}: ${why}`] : []
      }),
    )
    expect([...new Set(strayed)].slice(0, 40)).toEqual([])
  })

  it('holds the same for the reads the backend answers', () => {
    let ran = 0
    const strayed = BACKEND_OPERATIONS.filter((op) => op.annotations.readOnlyHint).flatMap((op) => {
      const properties = Object.entries((op.inputSchema.properties ?? {}) as Record<string, { enum?: readonly string[] }>)
      const enums = properties.flatMap(([name, schema]) => (schema.enum ?? []).flatMap((value) => bent(value).map((guess): Call => ({ [name]: guess }))))
      const ids = ID_NAMES.map((name): Call => ({ [name]: UUID, projectId: UUID }))
      return [...enums, ...ids].flatMap((guess) => {
        const { sent, repaired } = backendReadAsMeant(principal, op, guess)
        if (!repaired) return []
        ran += 1
        const why = strayedFrom(guess, sent, { path: '/api/agent' } as unknown as AgentOperation, undefined, undefined)
        return why ? [`${op.name} ${JSON.stringify(guess)}: ${why}`] : []
      })
    })
    expect([...new Set(strayed)].slice(0, 40)).toEqual([])
    expect(ran).toBeGreaterThan(0)
  })
})
