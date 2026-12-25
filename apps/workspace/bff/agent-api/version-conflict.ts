import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { doorCallOf } from './catalog'
import type { OperationInput, OperationResult } from './dispatch'
import { problemFailure, problemOf } from './door-problem'
import { NOT_SAVED } from './first-words'
import { doorInputOf, flatFieldsGiven } from './flat-call'
import { placeOfRoute } from './place-of-route'
import { isRecord } from './json-record'
import { sendLine } from './input-refusal'
import { givenWords } from './input-words'
import type { AgentOperation } from './operation'
import type { McpCallContext } from './telemetry'

type Held = Record<string, unknown>

interface Current {
  readonly version: string | number
  readonly changed: string
}

interface VersionGuard {
  readonly paged?: true
  readonly field: string
  readonly noun: string
  readonly read: string
  readonly current: (body: Held, input: OperationInput) => Current | null
}

const MOST_CHANGES = 8

const at = (value: unknown): string => (typeof value === 'string' && value.length >= 16 ? `, ${value.slice(0, 10)} ${value.slice(11, 16)} UTC` : '')

const recordIn = (value: unknown): Held => (isRecord(value) ? value : {})

const listed = (changes: readonly string[]): string =>
  changes.length > MOST_CHANGES ? `${changes.slice(0, MOST_CHANGES).join('; ')}; and ${changes.length - MOST_CHANGES} more` : changes.join('; ')

const PROFILE_PARTS = {
  facts: { noun: 'a fact', who: ', by a person' },
  assumptions: { noun: 'a suggestion', who: ', a suggestion' },
  goals: { noun: 'a goal', who: ', a goal' },
} as const

const valueOf = (held: unknown): unknown => (isRecord(held) ? held.value : held)

const same = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)

function profileChanges(sent: Held, now: Held): string[] {
  const inParts = Object.entries(PROFILE_PARTS).flatMap(([part, { noun, who }]) => {
    const before = recordIn(sent[part])
    const after = recordIn(now[part])
    const changed = Object.entries(after).filter(([key, held]) => !same(valueOf(before[key]), valueOf(held)))
    const gone = Object.keys(before).filter((key) => after[key] === undefined)
    return [
      ...changed.map(([key, held]) => `${key}${who}${at(recordIn(held).updatedAt)}, now ${givenWords(valueOf(held))}`),
      ...gone.map((key) => `${key}, no longer ${noun}`),
    ]
  })
  return same(sent.unknowns ?? [], now.unknowns ?? []) ? inParts : [...inParts, 'the open questions (`unknowns`)']
}

function currentProfile(body: Held, input: OperationInput): Current | null {
  if (typeof body.profileVersion !== 'number') return null
  const changes = profileChanges(recordIn(input.body), recordIn(body.profile))
  return { version: String(body.profileVersion), changed: changes.length > 0 ? listed(changes) : 'nothing that differs from what you sent' }
}

function currentVersion(body: Held): Current | null {
  const version = recordIn(body.version)
  if (typeof version.contentHash !== 'string') return null
  const who = version.createdByActor === 'agent' ? 'the agent’s draft' : 'the draft'
  return { version: version.contentHash, changed: `the text of ${who} (version ${String(version.versionNumber)}, ${String(version.state)})${at(version.updatedAt)}` }
}

function currentIssue(body: Held): Current | null {
  const issue = recordIn(body.annotation ?? body.issue)
  if (typeof issue.status !== 'string') return null
  const closer = typeof issue.closedByName === 'string' ? `, by ${issue.closedByName}` : ''
  return { version: issue.status, changed: `status${closer}${at(issue.closedAt ?? issue.updatedAt)}, now ${issue.status}` }
}

function currentRoom(body: Held, input: OperationInput): Current | null {
  const pages = Array.isArray(body.pages) ? body.pages.map(recordIn) : []
  const rooms = pages.flatMap((page) => (Array.isArray(page.rooms) ? page.rooms.map(recordIn) : []))
  const room = rooms.find(({ id }) => id === input.params?.roomId)
  if (!room || typeof room.revision !== 'number') return null
  const correction = recordIn(room.correction)
  const who = typeof correction.byName === 'string' ? `, by ${correction.byName}` : ''
  return { version: room.revision, changed: `the outline${who}${at(correction.at)}` }
}

function currentSkill(body: Held): Current | null {
  const skill = isRecord(body.skill) ? body.skill : body
  return typeof skill.revision === 'string' ? { version: skill.revision, changed: `the skill${at(skill.updatedAt)}` } : null
}

function currentDecision(body: Held): Current | null {
  const decision = recordIn(body.decision)
  return typeof decision.revision === 'number' ? { version: decision.revision, changed: 'the decision' } : null
}

const VERSION: VersionGuard = { field: 'ifMatch', noun: 'the version', read: 'document-version-state-get', current: currentVersion }
const ROOM: VersionGuard = { paged: true, field: 'expectedRevision', noun: 'the room', read: 'document-rooms-list', current: currentRoom }
const SKILL: VersionGuard = { field: 'revision', noun: 'the skill', read: 'platform-skill-get', current: currentSkill }

const DECISION: VersionGuard = { field: 'revision', noun: 'the decision', read: 'project-decision-get', current: currentDecision }

export const VERSION_GUARDS: Readonly<Record<string, VersionGuard>> = {
  'project-profile-replace': { field: 'ifMatch', noun: 'the profile', read: 'project-profile-get', current: currentProfile },
  'document-version-content-replace': VERSION,
  'document-version-publish': VERSION,
  'document-version-discard': VERSION,
  'document-version-approve': VERSION,
  'document-version-reject': VERSION,
  'document-version-request-changes': VERSION,
  'annotation-update': { field: 'expectedStatus', noun: 'the issue', read: 'annotation-get', current: currentIssue },
  'project-issue-update': { field: 'expectedStatus', noun: 'the issue', read: 'project-issue-get', current: currentIssue },
  'project-decision-correct': DECISION,
  'project-decision-decide': DECISION,
  'project-decision-replaces-set': DECISION,
  'document-room-update': ROOM,
  'document-room-correction-revert': ROOM,
  'platform-skill-update': SKILL,
  'platform-skill-files-put': SKILL,
}

export type ReadBody = (ctx: McpCallContext, name: string, given: OperationInput & Held) => Promise<{ body: unknown } | { refusal: string }>

const isVersionConflict = ({ status, body }: OperationResult): boolean =>
  status === 412 || (status === 409 && recordIn(recordIn(body).details).reason !== 'stale_draft')

const MOST_PAGES_READ = 25
const PAGES_PER_READ = 20

function readInputOf(guard: VersionGuard, input: OperationInput, cursor: string | null): OperationInput {
  if (!guard.paged) return { params: input.params }
  return { params: { id: String(input.params?.id) }, query: { limit: PAGES_PER_READ, ...(cursor === null ? {} : { cursor }) } }
}

async function currentOf(
  guard: VersionGuard,
  input: OperationInput,
  read: (cursor: string | null) => Promise<{ body: unknown } | { refusal: string }>,
): Promise<Current | null> {
  let cursor: string | null = null
  for (let asked = 0; asked < MOST_PAGES_READ; asked += 1) {
    const answer = await read(cursor)
    if (!('body' in answer)) return null
    const body = recordIn(answer.body)
    const now = guard.current(body, input)
    if (now || !guard.paged || typeof body.nextCursor !== 'string') return now
    cursor = body.nextCursor
  }
  return null
}

export async function versionConflict(
  ctx: McpCallContext,
  op: AgentOperation,
  input: OperationInput,
  result: OperationResult,
  readBody: ReadBody,
): Promise<CallToolResult | null> {
  const guard = VERSION_GUARDS[op.name]
  const place = placeOfRoute(op)
  const given = guard && isVersionConflict(result) ? flatFieldsGiven(op, place, input) : null
  const sent = given?.fields[guard?.field ?? '']
  if (!guard || !given || sent === undefined) return null
  const { name, input: chosen } = doorCallOf(guard.read)
  const now = await currentOf(guard, input, (query) => readBody(ctx, name, { ...chosen, ...readInputOf(guard, input, query) }))
  if (!now || String(now.version) === String(sent).replace(/^"(.*)"$/, '$1')) return null
  const call = sendLine(place.op.name, doorInputOf(place, { ...given, fields: { ...given.fields, [guard.field]: now.version } }))
  const again = call ? `To save yours all the same:\n${call}` : `To save yours all the same, send the call again with "${guard.field}": ${JSON.stringify(now.version)}.`
  const text = `${NOT_SAVED} ${guard.noun} is at ${givenWords(now.version)}, you sent ${givenWords(sent)}. Changed since: ${now.changed}. ${again}`
  return problemFailure(text, result.status, problemOf(result.status, result.body).code)
}
