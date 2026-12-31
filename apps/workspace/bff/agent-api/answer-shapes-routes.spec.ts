// @vitest-environment node
// @disk-inputs: app/**, bff/**, i18n*, i18n.d.ts, i18n.js, i18n.jsx, i18n.ts, i18n.tsx, i18n/**, package.d.json.ts, package.json, purger/**, shared/**, tests/**, tsconfig.json, ui/**, workers/**
import { fileURLToPath } from 'node:url'
import ts from 'typescript-api'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { listConversations } from '@/lib/conversations/service'
import type { listInbox } from '@/lib/inbox/service'
import type { listSkills } from '@/lib/skills/service'
import type { TaskPage, TaskView } from '@/lib/tasks/task-wire'
import type { FolderRow } from '@/lib/documents/shelf-folders'
import type { Project } from '@/lib/db/schema/projects'
import { findOperation } from './catalog'
import { fromOperationResult, valueOf } from './discovery-results'
import { readResponseBody } from './dispatch'
import { asScriptSees, printShape } from './testing/answer-print'
import { answerShapes, programFor, routeFileOf, type Shape } from './testing/answer-types'

const SESSION = vi.hoisted(() => ({
  userId: 'user_1',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  email: 'anna@example.test',
  name: 'Anna',
  role: 'admin',
  permissions: [] as string[],
  accessToken: '',
  featureFlags: null,
}))

const AT = vi.hoisted(() => new Date('2026-01-02T03:04:05.000Z'))

const FIXTURES = vi.hoisted(() => {
  const at = AT.toISOString()
  const task = {
    id: 't1', projectId: 'p1', name: 'Weekly check', prompt: 'Check the plans', skillName: null, output: 'chat' as const,
    dataSources: ['project'], grounding: null, pinnedAt: null, templateId: 'tpl', template: { id: 'tpl', name: 'Check', source: 'office' as const, follows: true },
    enabled: true, scheduleCron: '0 8 * * 1', scheduleTimezone: 'Europe/Vienna', dueAt: null, nextRunAt: at, lastRunAt: null,
    createdBy: 'user_1', createdAt: at, updatedAt: at,
  }
  const folder = { id: 'f1', projectId: null, parentId: null, name: 'Plans', path: 'Plans', description: null, createdAt: AT, updatedAt: AT }
  const project = {
    id: 'p1', organizationId: 'org_1', name: 'House', createdBy: 'user_1', collectionName: 'c1', workosResourceId: null,
    profile: { facts: {}, goals: {}, unknowns: [], assumptions: {} }, profileVersion: 1, profilePromptView: null, profileDisplay: null,
    profileUpdatedAt: null, status: 'active' as const, pausedAt: null, closedAt: null, closedBy: null, closedOutcome: null,
    startedOn: null, endedOn: null, deletedAt: null, createdAt: AT,
  }
  const skill = {
    id: 's1', name: 'pdf', description: 'PDF files', body: '#', metadata: { a: 'b' }, origin: 'platform' as const, scope: 'platform' as const,
    projectId: null, shadowedBy: null, canEdit: false, enabled: true, clonedFrom: null, categoryId: null, createdAt: AT, updatedAt: null,
  }
  const inboxItem = {
    id: 'i1', type: 'agent.work_done' as const, state: 'unread' as const, archived: false, read: false, actionable: true,
    resourceType: 'document' as const, resourceId: 'd1', projectId: 'p1', anchorId: null, actorName: 'Anna', actorUserId: 'user_1',
    count: 1, href: '/app/x', subject: 'Plan', related: null, excerpt: null, mentions: [{ targetId: 'user_2', display: 'Ben' }], variant: null,
    answerIn: null, createdAt: at, updatedAt: at,
  }
  const conversation = {
    id: 'c1', organizationId: 'org_1', projectId: null, title: 'Stairs', createdBy: 'user_1', createdAt: AT, updatedAt: AT,
    deletedAt: null, visibility: 'private' as const, audienceVersion: 1, engagement: null, tags: [], jobId: null,
    subjectResourceType: null, subjectResourceId: null, temporary: false, personalShelfUsedAt: null, connectorsUsedAt: null,
    startedInPersonal: false, startedByAgent: false, contentLocked: false, attention: null, shared: false,
  }
  const norm = {
    id: 'oib-2', short: 'OIB 2', title: 'Brandschutz', rank: 'ordinance', federal_state: '', topics: ['fire'], citation_url: '',
    source_url: 'https://example.test', document_number: '2', binding_note: '', aliases: [],
  }
  return { task, folder, project, skill, inboxItem, conversation, norm }
})

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => SESSION) }))
vi.mock('@/lib/limits/enforce', () => ({ enforceLimit: vi.fn(async () => ({ allowed: true })), rateLimitHeaders: vi.fn(() => ({})) }))
vi.mock('@/lib/db/tenant-context', () => ({
  runWithTenantSlot: (run: () => unknown) => run(),
  withTenant: (_organization: string, run: () => unknown) => run(),
}))
vi.mock('@/i18n/server', () => ({ getLocale: vi.fn(async () => 'en') }))
vi.mock('@/lib/authz/feature-flags', async (actual) => ({
  ...(await actual<object>()),
  requireAutomationEnabled: () => null,
  requireSkillsEnabled: () => null,
  isOfficeStandardsEnabled: () => false,
}))
vi.mock('@/lib/jobs/service', () => ({
  listJobs: vi.fn(async (): Promise<TaskPage> => ({ tasks: [FIXTURES.task], nextCursor: null })),
  getJob: vi.fn(async (): Promise<TaskView> => FIXTURES.task),
  createAndStartJob: vi.fn(async () => ({ task: FIXTURES.task })),
  deleteJob: vi.fn(async () => undefined),
  updateJob: vi.fn(),
}))
vi.mock('@/lib/projects/service', () => ({ listProjects: vi.fn(async (): Promise<Project[]> => [FIXTURES.project]), createProject: vi.fn() }))
vi.mock('@/lib/norms/service', () => ({ getNormRegistry: vi.fn(async () => ({ registry: { entries: [FIXTURES.norm], states: {} } })) }))
vi.mock('@/lib/inbox/service', () => ({
  listInbox: vi.fn(async (): ReturnType<typeof listInbox> => ({ items: [FIXTURES.inboxItem], pending: 1, counts: { requests: 1, news: 0, unread: 1, later: 0 }, hasMore: false, nextCursor: null })),
}))
vi.mock('@/lib/inbox/live-asks', () => ({ withProposalAsks: vi.fn(async (_session: unknown, items: unknown) => items) }))
vi.mock('@/lib/organizations/office-since', () => ({ officeSince: vi.fn(async () => undefined) }))
vi.mock('@/lib/conversations/service', () => ({
  listConversations: vi.fn(async (): ReturnType<typeof listConversations> => ({ conversations: [FIXTURES.conversation], nextCursor: 'n' })),
  createConversation: vi.fn(),
  deleteOwnConversations: vi.fn(),
  getConversation: vi.fn(),
  deleteConversation: vi.fn(async () => undefined),
  updateConversationEngagement: vi.fn(),
  updateConversationTitle: vi.fn(async () => {
    const { contentLocked: _locked, attention: _attention, shared: _shared, ...row } = FIXTURES.conversation
    return row
  }),
}))
vi.mock('@/lib/conversations/temporary', () => ({ setConversationTemporary: vi.fn() }))
vi.mock('@/lib/documents/document-delivery', () => ({
  getDocumentDownload: vi.fn(async () => ({ downloadUrl: 'https://files.example/a?sig=1', filename: 'a.pdf', contentType: 'application/pdf', fileSize: 3 })),
}))
vi.mock('@/lib/skills/service', () => ({
  listSkills: vi.fn(async (): ReturnType<typeof listSkills> => ({ skills: [FIXTURES.skill], categories: [{ id: 'k', name: 'Files', description: null, slug: null, sortOrder: 1, scope: 'org' }] })),
  createSkill: vi.fn(),
}))
vi.mock('@/lib/office-shelf/folder-service', () => ({
  listOfficeShelfFolders: vi.fn(async (): Promise<FolderRow[]> => [FIXTURES.folder]),
  createOfficeShelfFolder: vi.fn(),
}))
vi.mock('@/lib/documents/shelf-folders', async (actual) => ({
  ...(await actual<object>()),
  foldersForReader: vi.fn(async (_organization: string, folders: unknown) => folders),
}))
vi.mock('@/lib/projects/folder-service', () => ({
  createProjectFolder: vi.fn(async () => ({ ok: true, folder: FIXTURES.folder })),
  listProjectFolders: vi.fn(),
}))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/version-content', () => ({ readVersionContent: vi.fn(async () => '# Page') }))

const WORKSPACE = fileURLToPath(new URL('../../', import.meta.url))

interface Asked {
  readonly name: string
  readonly params?: Record<string, string>
  readonly query?: string
  readonly body?: unknown
  readonly hands?: object
}

const ASKED: readonly Asked[] = [
  { name: 'task-list', params: { id: 'p1' } },
  { name: 'task-get', params: { id: 'p1', taskId: 't1' } },
  { name: 'task-create', params: { id: 'p1' }, body: { name: 'Check', prompt: 'Check it', dataSources: ['project'] } },
  { name: 'task-delete', params: { id: 'p1', taskId: 't1' }, hands: { result: null } },
  { name: 'project-list', hands: { result: [{ name: 'House' }] } },
  { name: 'project-list', query: 'nameContains=Houses', hands: { result: [], similar: [{ name: 'House' }] } },
  { name: 'conversation-update', params: { id: 'c1' }, body: { title: 'Stairs' }, hands: { id: 'c1' } },
  { name: 'conversation-delete', params: { id: 'c1' }, hands: { result: null } },
  { name: 'document-download', params: { id: 'd1' }, hands: { filename: 'a.pdf' } },
  { name: 'document-download', params: { id: 'd1' }, query: 'redirect=1', hands: { redirect: true, location: 'https://files.example/a?sig=1' } },
  { name: 'norm-list' },
  { name: 'inbox-list' },
  { name: 'conversation-list' },
  { name: 'skill-list' },
  { name: 'office-shelf-folder-list' },
  { name: 'project-folder-create', params: { id: 'p1' }, body: { name: 'Plans' } },
  { name: 'document-version-content-get', params: { id: 'd1', versionId: 'v1' } },
]

const routeOf = (name: string) => {
  const found = findOperation(name)
  if (!found) throw new Error(`no operation ${name}`)
  return found
}

async function answered({ name, params = {}, query, body }: Asked): Promise<unknown> {
  const op = routeOf(name)
  const handler = (await op.load())[op.method]!
  const path = op.path.replace(/\[([^\]]+)\]/g, (_, key: string) => params[key]!)
  const response = await handler(
    new Request(`https://archos.test${path}${query ? `?${query}` : ''}`, { method: op.method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve(params) },
  )
  expect(response.status, name).toBeLessThan(400)
  const answer = { status: response.status, ok: true, body: await readResponseBody(response) }
  return valueOf(fromOperationResult(op, answer, { params }, null))
}

/** Where an answer and its shape disagree: an undeclared key, a missing one, or a value of another type. */
function disagreements(shape: Shape, value: unknown, at = '$'): string[] {
  const wrong = [`${at}: ${JSON.stringify(value)} is not ${JSON.stringify(shape).slice(0, 200)}`]
  switch (shape.kind) {
    case 'word':
      if (shape.word === 'unknown') return []
      if (shape.word === 'nothing') return value === undefined ? [] : wrong
      if (shape.word === 'null') return value === null ? [] : wrong
      return typeof value === shape.word ? [] : wrong
    case 'literal':
      return JSON.stringify(value) === shape.value ? [] : wrong
    case 'array':
      return Array.isArray(value) ? value.flatMap((item, index) => disagreements(shape.of, item, `${at}[${index}]`)) : wrong
    case 'tuple':
      return Array.isArray(value) ? shape.items.flatMap((item, index) => disagreements(item, value[index], `${at}[${index}]`)) : wrong
    case 'union': {
      const each = shape.members.map((member) => disagreements(member, value, at))
      return each.some((found) => found.length === 0) ? [] : each.reduce((best, found) => (found.length < best.length ? found : best))
    }
    case 'again':
      return typeof value === 'object' && value !== null ? [] : wrong
    default: {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return wrong
      if (shape.kind === 'dictionary') return Object.entries(value).flatMap(([key, item]) => disagreements(shape.of, item, `${at}.${key}`))
      const record = value as Record<string, unknown>
      const declared = new Set(shape.fields.map((field) => field.name))
      return [
        ...Object.keys(record).filter((key) => !declared.has(key)).map((key) => `${at}.${key} is answered and not in the shape`),
        ...shape.fields.flatMap((field) => {
          if (record[field.name] === undefined) return field.optional ? [] : [`${at}.${field.name} is in the shape and not answered`]
          return disagreements(field.shape, record[field.name], `${at}.${field.name}`)
        }),
      ]
    }
  }
}

describe('the shape an operation is described with', () => {
  let shapes: ReadonlyMap<string, Shape>
  beforeAll(() => {
    shapes = answerShapes(WORKSPACE, [...new Set(ASKED.map(({ name }) => name))].map(routeOf))
  }, 120_000)

  it.each(ASKED)('is what a script is handed for $name $query', async (asked) => {
    const value = await answered(asked)
    if (asked.hands) expect(value).toMatchObject(asked.hands)
    expect(disagreements(asScriptSees(shapes.get(asked.name)!), value)).toEqual([])
  })

  it('is not satisfied by an answer with a field more, a field less or another type', async () => {
    const shape = asScriptSees(shapes.get('task-get')!)
    const task = (await answered(ASKED[1]!)) as Record<string, unknown>
    const { name: _name, ...without } = task
    expect(disagreements(shape, { ...task, extra: 1 })).toEqual(['$.extra is answered and not in the shape'])
    expect(disagreements(shape, without)).toEqual(['$.name is in the shape and not answered'])
    expect(disagreements(shape, { ...task, enabled: 'yes' })).toHaveLength(1)
  })
})

function programWith(sources: Readonly<Record<string, string>>): ts.Program {
  const virtual = new Map(Object.entries(sources).map(([path, source]) => [routeFileOf(WORKSPACE, path), source]))
  return programFor(WORKSPACE, [...virtual.keys()], (options) => {
    const host = ts.createCompilerHost(options)
    const { fileExists, getSourceFile, readFile } = host
    return {
      ...host,
      fileExists: (name) => virtual.has(name) || fileExists(name),
      readFile: (name) => virtual.get(name) ?? readFile(name),
      getSourceFile: (name, version, ...rest) => {
        const source = virtual.get(name)
        return source === undefined ? getSourceFile(name, version, ...rest) : ts.createSourceFile(name, source, version, true)
      },
    }
  })
}

const probe = { name: 'probe', method: 'GET', path: '/api/probe' } as const

const shownFor = (source: string): string => printShape(answerShapes(WORKSPACE, [probe], programWith({ [probe.path]: source })).get('probe')!).answer

describe('a changed route answer', () => {
  it('changes the shape the committed file is compared with', { timeout: 120_000 }, () => {
    expect(shownFor('export const GET = async () => ({ items: [{ id: "a" }] })')).toBe('{ items: { id: string }[] }')
    expect(shownFor('export const GET = async () => ({ items: [{ id: "a", size: 1 }], next: null as string | null })')).toBe(
      '{ items: { id: string; size: number }[]; next: string | null }',
    )
  })
})

describe('the order the compiler reads the routes in', () => {
  const other = { name: 'other', method: 'GET', path: '/api/a-other' } as const
  const answer = `
    type Kind = Record<'alpha' | 'omega', number>
    declare const many: boolean
    export const GET = async () => (many ? { kind: null as unknown as Kind, z: 1 } : { a: 'x' as 'alpha' | 'omega' })
  `
  const printedAfter = (before: string): string => {
    const program = programWith({ [other.path]: before, [probe.path]: answer })
    answerShapes(WORKSPACE, [other], program)
    return printShape(answerShapes(WORKSPACE, [probe], program).get('probe')!).answer
  }

  it('does not change a shape', { timeout: 180_000 }, () => {
    const one = printedAfter("export const GET = async () => ({ first: 'alpha' as const, then: 'omega' as const })")
    const two = printedAfter("export const GET = async () => ({ first: 'omega' as const, then: 'alpha' as const })")
    expect(two).toBe(one)
  })
})

describe('the types a shape keeps closed', () => {
  const many = Array.from({ length: 12 }, (_, at) => `part${at}: { evidence: { v${at}: number[]; tag: string } }`).join(', ')
  const source = `
    interface Evidence2 { own: boolean }
    declare const value: { ${many}; evidence2: Evidence2 }
    export const GET = async () => value
  `

  it('can each be opened, and no name stands for two of them', { timeout: 120_000 }, () => {
    const { answer, openable } = printShape(answerShapes(WORKSPACE, [probe], programWith({ [probe.path]: source })).get('probe')!)
    const text = [answer, ...Object.values(openable)].join('\n')
    const closed = [...text.matchAll(/(\w+) \{…\}/g)].map(([, name]) => name!)
    expect(closed.length).toBeGreaterThan(0)
    expect(Object.keys(openable).sort()).toEqual([...new Set(closed)].sort())
    const defined = [...text.matchAll(/^(\w+) = /gm)].map(([, name]) => name!)
    expect(new Set(defined).size).toBe(defined.length)
    expect(defined.filter((name) => name.startsWith('Evidence')).length).toBe(13)
  })
})
