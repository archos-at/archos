/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(),
}))
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(),
}))
vi.mock('./personal-shelf-read', () => ({ admitPersonalShelfRead: vi.fn(async () => true) }))
vi.mock('@/lib/documents/personal-shelf-door', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/documents/personal-shelf-door')>()),
  admitPersonalShelfForTurn: vi.fn(),
}))
vi.mock('./operation-proposals', () => ({ proposeOperation: vi.fn() }))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordCapabilityMissing: vi.fn() }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: vi.fn((_tenant: unknown, run: () => unknown) => run()) }))
vi.mock('./operation-targets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./operation-targets')>()),
  placesOf: vi.fn(),
}))
vi.mock('@/lib/cross-project/audience-reach', () => ({ audienceReachAmong: vi.fn() }))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree: vi.fn(async () => []) }))
vi.mock('./conversation-audience', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./conversation-audience')>()),
  conversationAudienceOf: vi.fn(),
  ownRestrictingFolders: vi.fn(async () => ['folder_own']),
  recordWorkspaceHandOut: vi.fn(),
  shelfUseSinceJudged: vi.fn(async () => null),
}))

import { audienceReachAmong } from '@/lib/cross-project/audience-reach'
import type { Project } from '@/lib/db/schema/projects'
import { BACKEND_OPERATIONS, callBackendOperation } from './backend-operations'
import { AGENT_OPERATIONS } from './catalog'
import {
  type ConversationAudience,
  READ_REFUSALS,
  conversationAudienceOf,
  ownRestrictingFolders,
  recordWorkspaceHandOut,
  shelfUseSinceJudged,
} from './conversation-audience'
import { callDecision, canSee } from './policy'
import { callOperation } from './dispatch'
import { admitPersonalShelfForTurn } from '@/lib/documents/personal-shelf-door'
import { admitPersonalShelfRead } from './personal-shelf-read'
import { runBackendOperation, runOperation } from './discovery'
import { doorCall } from './testing/door-call'
import { type AgentOperation, annotationsOf } from './operation'
import { proposeOperation } from './operation-proposals'
import { KEY_TARGETS, placesOf } from './operation-targets'
import type { AgentPrincipal } from './principal'
import { NOT_ALLOWED } from './first-words'
import { AUDIENCE_READS, readGateFor, sharedConversationReadRefusal } from './read-gate'

const LINK_BEARING_OPERATIONS = new Set(['document-download', 'document-preview-get', 'document-thumbnail-get', 'bim-model-source-get'])

const PROJECT = '3f2b8c1e-5d47-4a90-8b6e-2c1d9e7f0a34'
const DOCUMENT = '8a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c'

const visibleRoutes = (principal: AgentPrincipal) => AGENT_OPERATIONS.filter((op) => canSee(principal, op))

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: null,
}

const inProduct = (): AgentPrincipal => ({
  actor: 'piloti',
  credential: 'turn',
  session,
  clientId: null,
  scopes: [],
  conversationId: 'conv_1',
  projectId: 'proj_1',
  answerMessageId: '6f1c2b8e-3d4a-5b6c-8d7e-9f0a1b2c3d4e',
})
const ctx = (principal: AgentPrincipal) => ({ principal })

const text = (result: { content: unknown[] }) => (result.content[0] as { text: string }).text

const audienceOf = (solo: boolean): ConversationAudience => ({
  row: { exists: true, projectId: 'proj_1', createdBy: 'user_1', visibility: 'private', grantees: solo ? [] : ['user_2'], version: solo ? 2 : 3 },
  solo,
  version: solo ? 2 : 3,
  workspaceRead: solo ? ('all' as const) : ('document+projectFacts' as const),
})
const reachOf = (ids: string[], solo: boolean) => ({
  projects: ids.map((id) => ({ id }) as Project),
  restrictedFolders: solo,
  version: audienceOf(solo).version,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(callOperation).mockResolvedValue({ status: 200, ok: true, body: { ok: true } })
  vi.mocked(callBackendOperation).mockResolvedValue({ status: 200, ok: true, body: { result: 'ok' } })
  vi.mocked(recordWorkspaceHandOut).mockResolvedValue(true)
  vi.mocked(placesOf).mockResolvedValue([])
})

describe('in a shared conversation', () => {
  beforeEach(() => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audienceOf(false))
  })

  const reads = visibleRoutes(inProduct()).filter((op) => annotationsOf(op).readOnlyHint && callDecision(inProduct(), op) === 'run')
  const unlisted = reads.filter((op) => (!AUDIENCE_READS[op.name] || AUDIENCE_READS[op.name].only) && !op.selfJudged)

  it('has reads to hold (the walk below is not vacuous)', () => {
    expect(unlisted.length).toBeGreaterThan(50)
  })

  it.each(unlisted.map((op) => [op.name, op.tier === 'code', op.shelfSelector !== undefined] as const))('%s never reaches callOperation', async (name, codeOnly, onShelf) => {
    const caller = codeOnly ? { ...ctx(inProduct()), codeRun: true as const } : ctx(inProduct())
    const result = await runOperation(caller, ...doorCall(name, { params: { id: PROJECT }, ...(onShelf ? { shelf: PROJECT } : {}) }))
    expect(callOperation).not.toHaveBeenCalled()
    expect(recordWorkspaceHandOut).not.toHaveBeenCalled()
    expect(result.isError).toBe(true)
    expect(text(result)).toBe(`${NOT_ALLOWED} ${sharedConversationReadRefusal()}`)
  })

  it.each(BACKEND_OPERATIONS.map((op) => [op.name, op] as const))('%s never reaches callBackendOperation', async (_name, op) => {
    const result = await runBackendOperation(ctx(inProduct()), op, { projectId: 'proj_1' })
    expect(callBackendOperation).not.toHaveBeenCalled()
    expect(result.isError).toBe(true)
  })

  it('lists only reads of the catalog that name the one kind of place they carry, and no link', () => {
    for (const [name, { carries, only }] of Object.entries(AUDIENCE_READS)) {
      const op = reads.find((candidate) => candidate.name === name)
      expect(op, `${name} is not a read the in-product agent runs`).toBeDefined()
      expect(LINK_BEARING_OPERATIONS.has(name), `${name} hands on a link`).toBe(false)
      expect(op?.spansProjects, `${name} spans projects`).toBeUndefined()
      const segment = carries === 'document' ? '/api/documents/[id]' : '/api/projects/[id]'
      expect(op?.path.startsWith(segment), `${name} must name its ${carries} in its path`).toBe(true)
      expect(op?.path.match(/\[[^\]]+\]/g), `${name} must name nothing else`).toHaveLength(1)
      expect(Boolean(op?.query), `${name} says what it must be asked with`).toBe(only !== undefined)
      expect(op?.body, name).toBeUndefined()
    }
  })

  it('runs a listed read of a project in the audience’s reach, recorded before it runs', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_closed', conversationId: null }])
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf(['proj_closed'], false))
    const result = await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_closed' } }))
    expect(result.isError).toBeUndefined()
    expect(recordWorkspaceHandOut).toHaveBeenCalledWith(expect.anything(), audienceOf(false), {
      projectIds: ['proj_closed'],
      folderIds: [],
    })
    expect(vi.mocked(recordWorkspaceHandOut).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(callOperation).mock.invocationCallOrder[0],
    )
    expect(ownRestrictingFolders).not.toHaveBeenCalled()
  })

  it('runs a read that answers for everybody only on request, once it is asked for that', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_closed', conversationId: null }])
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf(['proj_closed'], false))
    const list = (query: Record<string, unknown>) => runOperation(ctx(inProduct()), ...doorCall('project-decision-list', { params: { id: 'proj_closed' }, query }))
    expect((await list({ forEverybody: 'true', asFiles: 'true' })).isError).toBeUndefined()
    expect((await list({ asFiles: 'true' })).isError).toBe(true)
  })

  it('refuses a listed read of a project outside the reach, and records nothing', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_active', conversationId: null }])
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf([], false))
    const result = await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_active' } }))
    expect(text(result)).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.outsideReach}`)
    expect(callOperation).not.toHaveBeenCalled()
    expect(recordWorkspaceHandOut).not.toHaveBeenCalled()
  })

  it('refuses a held document or another conversation’s file, even in reach', async () => {
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf(['proj_closed'], false))
    vi.mocked(placesOf).mockResolvedValueOnce([
      { projectId: 'proj_closed', conversationId: null, document: { folderId: null, passedScreening: false } },
    ])
    expect(text(await runOperation(ctx(inProduct()), ...doorCall('document-get', { params: { id: 'doc_1' } })))).toBe(
      `${NOT_ALLOWED} ${READ_REFUSALS.notEveryReader}`,
    )
    vi.mocked(placesOf).mockResolvedValueOnce([
      { projectId: 'proj_1', conversationId: 'conv_other', document: { folderId: null, passedScreening: true } },
    ])
    expect(text(await runOperation(ctx(inProduct()), ...doorCall('document-get', { params: { id: 'doc_2' } })))).toBe(
      `${NOT_ALLOWED} ${READ_REFUSALS.notEveryReader}`,
    )
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('reads the audience once per request, however many reads it carries', async () => {
    const principal = inProduct()
    for (const op of unlisted.slice(0, 5)) await runOperation(ctx(principal), ...doorCall(op.name, {}))
    expect(conversationAudienceOf).toHaveBeenCalledTimes(1)
  })

  it('still files a write as a proposal: it runs as whoever accepts it', async () => {
    vi.mocked(proposeOperation).mockResolvedValue({ proposalId: 'prop_1', summary: 'Rename' })
    const write = visibleRoutes(inProduct()).find((op) => callDecision(inProduct(), op) === 'propose' && !op.params)
    expect(write).toBeDefined()
    await runOperation(ctx(inProduct()), ...doorCall(write!.name, {}))
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('never hands on a link', async () => {
    for (const name of LINK_BEARING_OPERATIONS) {
      expect(AGENT_OPERATIONS.some((op) => op.name === name), `${name} is not in the catalog`).toBe(true)
    }
    expect(await readGateFor(inProduct()).mayHandOnLink()).toBe(false)
  })

  it('fails closed when the audience cannot be read', async () => {
    vi.mocked(conversationAudienceOf).mockRejectedValue(new Error('database down'))
    const result = await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_1' } }))
    expect(result.isError).toBe(true)
    expect(callOperation).not.toHaveBeenCalled()
  })
})

describe('a read that judges its own reach', () => {
  const selfJudged = AGENT_OPERATIONS.filter((op) => op.selfJudged)

  it('is exactly the cross-project lookups, each a read whose route records its own hand-out', () => {
    expect(selfJudged.map((op) => op.name).sort()).toEqual(['cross-project-brief', 'cross-project-projects', 'cross-project-search'])
    for (const op of selfJudged) {
      expect(annotationsOf(op).readOnlyHint, op.name).toBe(true)
      expect(op.spansProjects, op.name).toBe('always')
    }
  })

  it.each([
    ['a shared conversation', false],
    ['a conversation that is the requester’s alone', true],
  ])('runs in %s of a project, unjudged and unrecorded by the gate', async (_label, solo) => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audienceOf(solo))
    for (const op of selfJudged) {
      const result = await runOperation(ctx(inProduct()), ...doorCall(op.name, { body: { projectId: '33333333-3333-4333-8333-333333333333', query: 'Traufe' } }))
      expect(result.isError, op.name).toBeUndefined()
    }
    expect(callOperation).toHaveBeenCalledTimes(selfJudged.length)
    expect(recordWorkspaceHandOut).not.toHaveBeenCalled()
    expect(shelfUseSinceJudged).not.toHaveBeenCalled()
  })

  it('leaves every other read that spans projects refused in a project conversation', async () => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audienceOf(true))
    expect(text(await runOperation(ctx(inProduct()), ...doorCall('project-list', {})))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.spansProjects}`)
    expect(callOperation).not.toHaveBeenCalled()
  })
})

describe('in a conversation that is the requester’s alone', () => {
  beforeEach(() => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(audienceOf(true))
  })

  it('admits the owner’s shelf before it reads that shelf’s folders or bin, or refuses the read', async () => {
    for (const route of ['personal-shelf-folder-list', 'personal-shelf-folder-bin-list']) {
      expect((await runOperation(ctx(inProduct()), ...doorCall(route))).isError, route).toBeUndefined()
      vi.mocked(admitPersonalShelfRead).mockResolvedValueOnce(false)
      expect(text(await runOperation(ctx(inProduct()), ...doorCall(route))), route).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.personalShelf}`)
    }
    expect(admitPersonalShelfRead).toHaveBeenCalledTimes(4)
    expect(vi.mocked(callOperation).mock.calls.map(([op]) => op.name)).toEqual(['personal-shelf-folder-list', 'personal-shelf-folder-bin-list'])
  })

  it('records each read before it runs, with the own project’s folders computed once per request', async () => {
    const principal = inProduct()
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
    await runOperation(ctx(principal), ...doorCall('project-get', { params: { id: 'proj_1' } }))
    await runOperation(ctx(principal), ...doorCall('project-member-list', { params: { id: 'proj_1' } }))
    expect(recordWorkspaceHandOut).toHaveBeenCalledTimes(2)
    expect(recordWorkspaceHandOut).toHaveBeenCalledWith(principal, audienceOf(true), {
      projectIds: [],
      folderIds: ['folder_own'],
    })
    expect(ownRestrictingFolders).toHaveBeenCalledTimes(1)
    expect(vi.mocked(recordWorkspaceHandOut).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(callOperation).mock.invocationCallOrder[0],
    )
    expect(callOperation).toHaveBeenCalledTimes(2)
  })

  it('withholds what a read brought back when a chat it named drew on its owner’s shelf meanwhile', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
    vi.mocked(shelfUseSinceJudged).mockResolvedValueOnce({ refusal: READ_REFUSALS.personalShelf })
    vi.mocked(callOperation).mockResolvedValueOnce({ status: 200, ok: true, body: { title: 'Bewerbung privat' } })

    const result = await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_1' } }))

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).not.toContain('Bewerbung privat')
    expect(shelfUseSinceJudged).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ path: '/api/projects/[id]' }), {
      params: { id: 'proj_1' },
    })
  })

  it('admits the owner’s shelf for the reading turn when the chat it read drew on it meanwhile, or withholds the read', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
    vi.mocked(shelfUseSinceJudged).mockResolvedValue({ ownerShelf: true })

    expect((await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_1' } }))).isError).toBeUndefined()
    expect(admitPersonalShelfRead).toHaveBeenCalledTimes(1)

    vi.mocked(admitPersonalShelfRead).mockResolvedValueOnce(false)
    expect((await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_1' } }))).isError).toBe(true)
    vi.mocked(shelfUseSinceJudged).mockResolvedValue(null)
  })

  it('runs a read of another project in reach as a hand-out of that project', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_b', conversationId: null }])
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf(['proj_b'], true))
    const result = await runOperation(ctx(inProduct()), ...doorCall('project-get', { params: { id: 'proj_b' } }))
    expect(result.isError).toBeUndefined()
    expect(recordWorkspaceHandOut).toHaveBeenCalledWith(expect.anything(), audienceOf(true), {
      projectIds: ['proj_b'],
      folderIds: [],
    })
    expect(audienceReachAmong).toHaveBeenCalledWith(session, 'conv_1', audienceOf(true).row, ['proj_b'])
  })

  it('judges each stored document design-system-import names in `files` as any named document, and reads no other', async () => {
    const letterhead = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
    const input = { body: { files: [{ name: 'Studie.pdf', contentBase64: 'JVBERi0=' }, { documentId: letterhead }] } }
    const filedIn = (projectId: string) => [{ projectId, conversationId: null, document: { folderId: null, passedScreening: true } }]

    vi.mocked(placesOf).mockResolvedValue(filedIn('proj_b'))
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf([], true))
    expect(text(await runOperation(ctx(inProduct()), ...doorCall('design-system-import', input)))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.outsideReach}`)
    expect(placesOf).toHaveBeenCalledWith('org_1', 'user_1', [{ type: 'document', id: letterhead }])
    expect(callOperation).not.toHaveBeenCalled()

    vi.mocked(placesOf).mockResolvedValue(filedIn('proj_1'))
    expect((await runOperation(ctx(inProduct()), ...doorCall('design-system-import', input))).isError).toBeUndefined()
    expect(recordWorkspaceHandOut).toHaveBeenCalledWith(expect.anything(), audienceOf(true), { projectIds: [], folderIds: ['folder_own'] })
    expect(callOperation).toHaveBeenCalledTimes(1)
  })

  it('runs nothing outside the reach, and relays the refusal', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_b', conversationId: null }])
    vi.mocked(audienceReachAmong).mockResolvedValue(reachOf([], true))
    const result = await runOperation(ctx(inProduct()), ...doorCall('document-get', { params: { id: 'doc_1' } }))
    expect(text(result)).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.outsideReach}`)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('says which field takes an id where a file name stands, and that a well-formed id is nowhere', async () => {
    vi.mocked(placesOf).mockResolvedValue([null])
    const compare = (older: string) =>
      runOperation(ctx(inProduct()), ...doorCall('document-revision-compare', { params: { id: 'plan.pdf' }, body: { older } }))

    expect(text(await compare('older plan.pdf'))).toContain('takes an id (a UUID) for "older", not "older plan.pdf"')
    expect(text(await compare(PROJECT))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.unknown}`)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('runs nothing once the lock finds the audience changed', async () => {
    vi.mocked(recordWorkspaceHandOut).mockResolvedValue(false)
    const result = await runOperation(ctx(inProduct()), ...doorCall('inbox-summary-get', {}))
    expect(text(result)).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.audienceChanged}`)
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('hands a backend read the turn’s own signed envelope, after recording it, so the read keeps the conversation (ADR-0221)', async () => {
    const signedTurn = { envelope: { header: 'env', signature: 'sig' }, decision: null }
    const op = BACKEND_OPERATIONS.find((candidate) => candidate.name === 'knowledge-search')!

    await runBackendOperation(ctx({ ...inProduct(), signedTurn }), op, { projectId: 'proj_1', query: 'Brandschutz' })

    expect(recordWorkspaceHandOut).toHaveBeenCalled()
    expect(vi.mocked(callBackendOperation).mock.calls[0]?.[3]).toMatchObject({
      turn: { signed: signedTurn, projectId: 'proj_1' },
    })
  })

  it('judges the project a backend read names, as any read’s target', async () => {
    vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
    const op = BACKEND_OPERATIONS.find((candidate) => candidate.name === 'passage-read')!

    await runBackendOperation(ctx(inProduct()), op, { projectId: 'proj_1', document: 'OIB 2' })

    expect(vi.mocked(placesOf).mock.calls[0]?.[2]).toEqual([{ type: 'project', id: 'proj_1' }])
    expect(callBackendOperation).toHaveBeenCalledTimes(1)
  })

  it('runs nothing when the record cannot be written', async () => {
    vi.mocked(recordWorkspaceHandOut).mockRejectedValue(new Error('lock timeout'))
    const result = await runOperation(ctx(inProduct()), ...doorCall('inbox-summary-get', {}))
    expect(result.isError).toBe(true)
    expect(callOperation).not.toHaveBeenCalled()
  })
})

const SHELF_SCOPED =
  'a project only when its `projectId` names one, which the gate judges as any named project; else the office shelf, which belongs to no project'

const READS_WITHOUT_PROJECT_CONTENT: Readonly<Record<string, string>> = {
  'citation-style-get': "the office country's released citation style, a platform record that belongs to no project",
  'inbox-summary-get': 'a count of waiting items, no item',
  'organization-cad-updates-get': 'when the office’s computers take a new version of the connector, and which version is the newest',
  'organization-cad-reports-get': 'what the office’s computers report on how the connector is used, and who chose it',
  'feedback-report-list': "the person's own product feedback to the product team, which belongs to no project",
  'feedback-office-report-list': "the office's product feedback to the product team, which belongs to no project",
  'office-shelf-folder-list': 'the office shelf, which belongs to no project',
  'office-shelf-folder-bin-list': 'the office shelf’s bin, which belongs to no project',
  'personal-shelf-folder-list':
    'the caller’s own shelf, which belongs to no project; the gate admits that shelf first (servesOwnShelf), as it does a read naming `scope: personal`',
  'personal-shelf-folder-bin-list':
    'the caller’s own shelf’s bin, which belongs to no project; the gate admits that shelf first (servesOwnShelf), as it does a read naming `scope: personal`',
  'document-list': SHELF_SCOPED,
  'document-summary-get': SHELF_SCOPED,
  'document-by-name-resolve': SHELF_SCOPED,
  'document-name-match': SHELF_SCOPED,
  'document-revision-candidates': SHELF_SCOPED,
  'office-shelf-root-sort-get': 'the office shelf, which belongs to no project',
  'base-knowledge-list': 'the office shelf’s standards, commentaries and directives, which belong to no project',
  'base-knowledge-folder-list': 'the office shelf’s base-knowledge folders, which belong to no project',
  'base-knowledge-edition-as-of':
    'which edition of a law applied, from records that belong to no project; a project’s procedure dates only when its `projectId` names one, which the gate judges as any named project',
  'base-knowledge-work-list': 'the works of the base knowledge the office reads, which belong to no project',
  'knowledge-base-get': 'the platform’s base corpus, the same for every organization',
  'site-resolve': 'a public address register and the organization’s own rulesets, read for the typed text; no project is read',
  'help-get': 'the product’s own help, written by its developers',
  'release-note-list': 'the product’s release notes, the same for every organization',
  'norm-list': 'the platform’s norm register, public law pointers, the same for every organization',
  'organization-member-list': 'the organization’s members, which every member sees',
  'organization-invitation-list': 'who is invited to the organization, which belongs to no project',
  'organization-role-list': 'the organization’s roles',
  'organization-memory-list': 'the knowledge shared by every project, which every member reads',
  'design-system-list':
    'the office’s design systems (an id, a name, a revision); a project’s own system only where the person may view that project, and never its content',
  'design-system-check': 'the compiler’s verdict on a proposed look, read against the office’s or the brand default’s files; a stored document only where `fromDocuments[].documentId` names one, which the gate judges as any named document',
  'design-system-draft-preview':
    'a sample set in the proposed look, with invented content; a stored document only where `fromDocuments[].documentId` names one, which the gate judges as any named document',
  'design-system-import':
    'the files the request carries, read against the brand default; a stored document only where `files[].documentId` names one, which the gate judges as any named document',
  'design-system-resolve':
    'which look a project’s files take (its slots and rules, as design-system-get answers them by id), never a project’s content; a named `projectId` is judged as any named project, and project:view is checked first',
  'office-conventions-list': 'the office’s conventions, counted as patterns over several projects and shown as shapes; every member reads them',
  'organization-storage-get': 'storage totals of the organization',
  'organization-countries-get': 'the organization’s home country and the countries it is entitled to',
  'coverage-get': 'how far the platform’s base knowledge goes per entitled country, records that belong to no project',
  'skill-list': 'the organization’s skills',
  'skill-search': 'the organization’s skills, which every member reads',
  'skill-invocable-list': 'the skills the person may invoke',
  'skill-category-list': 'the skill categories',
  'personal-memory-list':
    'notes about the person themself (how they want answers, their role), kept on no project and read by that person alone; the same notes already open every turn of theirs',
  'document-bin-terms-get': 'a date computed from the office’s bin retention; it reads no document and no project',
  'saved-search-list':
    'search questions the person saved or the office shared, never a result: a scope may name a project by id, none of its content',
}

describe('every read of no named place either spans projects or carries no project’s content', () => {
  const namesSomething = (op: AgentOperation): boolean => {
    if (/\[[^\]]+\]/.test(op.path)) return true
    const shapes = [op.query, op.body].filter((schema): schema is z.ZodObject => schema instanceof z.ZodObject)
    return shapes.some((schema) =>
      Object.entries(schema.shape).some(([key, field]) => (key in KEY_TARGETS || key === 'resourceId' || key === 'entityId') && !(field as z.ZodType).isOptional()),
    )
  }
  const unscoped = visibleRoutes(inProduct()).filter(
    (op) => annotationsOf(op).readOnlyHint && callDecision(inProduct(), op) === 'run' && !op.spansProjects && !namesSomething(op),
  )

  it.each(unscoped.map((op) => [op.name]))('%s is listed with the reason it carries no project’s content', (name) => {
    expect(READS_WITHOUT_PROJECT_CONTENT[name], `${name}: declare spansProjects, or list it with a reason`).toBeTruthy()
  })

  it('lists nothing that has left the catalog or now spans projects', () => {
    for (const name of Object.keys(READS_WITHOUT_PROJECT_CONTENT)) {
      expect(unscoped.some((op) => op.name === name), `${name} is no longer an unscoped read`).toBe(true)
    }
  })

  it('marks the reads the review found leaking other projects’ content into a project conversation', () => {
    const spans = (name: string) => AGENT_OPERATIONS.find((op) => op.name === name)?.spansProjects
    expect(spans('passage-similar-search')).toBe('always')
    expect(spans('project-list')).toBe('always')
    expect(spans('inbox-list')).toBe('always')
    expect(spans('conversation-list')).toBe('unlessScoped')
  })
})

describe('outside a conversation', () => {
  it('reads the audience of nothing and records nothing for an external agent', async () => {
    vi.mocked(conversationAudienceOf).mockResolvedValue(null)
    const person: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] }
    const result = await runOperation(ctx(person), ...doorCall('project-list', {}))
    expect(result.isError).toBeUndefined()
    expect(recordWorkspaceHandOut).not.toHaveBeenCalled()
    expect(callOperation).toHaveBeenCalledTimes(1)
  })

  describe('a turn without a conversation', () => {
    const headless = (projectId: string | null = 'proj_1'): AgentPrincipal => ({ ...inProduct(), conversationId: null, projectId })

    it('reads what lives in the project it was started in', async () => {
      vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
      const result = await runOperation(ctx(headless()), ...doorCall('project-get', { params: { id: 'proj_1' } }))
      expect(result.isError).toBeUndefined()
      expect(callOperation).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['another project', { projectId: 'proj_b', conversationId: null }],
      ['a conversation', { projectId: 'proj_1', conversationId: 'conv_9' }],
      ['the person’s own shelf', { projectId: null, conversationId: null }],
    ])('refuses a read of %s', async (_label, place) => {
      vi.mocked(placesOf).mockResolvedValue([place])
      const result = await runOperation(ctx(headless()), ...doorCall('project-get', { params: { id: 'proj_b' } }))
      expect(text(result)).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`)
      expect(callOperation).not.toHaveBeenCalled()
    })

    it('refuses a read of the person’s own shelf’s folders or bin', async () => {
      for (const route of ['personal-shelf-folder-list', 'personal-shelf-folder-bin-list']) {
        expect(text(await runOperation(ctx(headless()), ...doorCall(route))), route).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`)
      }
      expect(callOperation).not.toHaveBeenCalled()
    })

    it('judges a backend read by the project it names: its own runs, another is refused', async () => {
      const op = BACKEND_OPERATIONS.find((candidate) => candidate.name === 'passage-read')!
      vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
      expect((await runBackendOperation(ctx(headless()), op, { projectId: 'proj_1', document: 'OIB 2' })).isError).toBeUndefined()
      vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_b', conversationId: null }])
      const other = await runBackendOperation(ctx(headless()), op, { projectId: 'proj_b', document: 'OIB 2' })
      expect(text(other)).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`)
      expect(callBackendOperation).toHaveBeenCalledTimes(1)
    })

    describe('asked from outside by the person’s own client', () => {
      const OFFICE = 'office_org_1'
      const OWN = 'personal_org_1__user_1'
      const outside = (shelves: string[], projectId: string | null = null): AgentPrincipal => ({ ...headless(projectId), shelvesFromOutside: shelves })
      const lies = (collectionName: string, more: { personal?: true; conversationId?: string } = {}) =>
        vi.mocked(placesOf).mockResolvedValue([
          {
            projectId: null,
            conversationId: more.conversationId ?? null,
            personal: more.personal === true,
            document: { folderId: null, passedScreening: true, collectionName },
          },
        ])
      const read = (principal: AgentPrincipal) => runOperation(ctx(principal), ...doorCall('document-get', { params: { id: DOCUMENT } }))

      it.each([null, 'proj_1'])('reads a document on a shelf the call was signed for (project %s)', async (projectId) => {
        lies(OFFICE)
        expect((await read(outside([OFFICE], projectId))).isError).toBeUndefined()
        expect(admitPersonalShelfForTurn).not.toHaveBeenCalled()
      })

      it('reads the person’s own document, and opens their shelf to this call, where it was signed for it', async () => {
        lies(OWN, { personal: true })
        const principal = outside([OFFICE, OWN])
        expect((await read(principal)).isError).toBeUndefined()
        expect(admitPersonalShelfForTurn).toHaveBeenCalledWith(principal.session)
      })

      it.each([
        ['a shelf it was not signed for', () => lies(OWN, { personal: true }), [OFFICE]],
        ['a conversation’s file, whatever it was signed for', () => lies(OFFICE, { conversationId: 'conv_9' }), [OFFICE]],
      ] as const)('refuses a document on %s', async (_label, place, shelves) => {
        place()
        expect(text(await read(outside([...shelves])))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`)
        expect(admitPersonalShelfForTurn).not.toHaveBeenCalled()
      })

      it.each([
        ['listed where the call was signed for it', [OFFICE, OWN], true],
        ['not listed where it was not', [OFFICE], false],
        ['not listed for the shelf of a colleague', [OFFICE, 'personal_org_1__user_ina'], false],
      ] as const)('has the person’s own shelf %s', async (_label, shelves, listed) => {
        vi.mocked(placesOf).mockResolvedValue([])
        const answer = await runOperation(ctx(outside([...shelves])), ...doorCall('personal-shelf-folder-list', {}))
        if (listed) expect(answer.isError).toBeUndefined()
        else expect(text(answer)).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`)
        expect(admitPersonalShelfForTurn).toHaveBeenCalledTimes(listed ? 1 : 0)
      })

      it('lists nothing else: without a project only a named document is read', async () => {
        vi.mocked(placesOf).mockResolvedValue([])
        expect(text(await runOperation(ctx(outside([OFFICE])), ...doorCall('project-list', {})))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`)
        expect(callOperation).not.toHaveBeenCalled()
      })
    })

    it('refuses a read that spans projects, and every read when the turn names no project', async () => {
      expect(text(await runOperation(ctx(headless()), ...doorCall('project-list', {})))).toBe(`${NOT_ALLOWED} ${READ_REFUSALS.spansProjects}`)
      vi.mocked(placesOf).mockResolvedValue([{ projectId: 'proj_1', conversationId: null }])
      expect(text(await runOperation(ctx(headless(null)), ...doorCall('project-get', { params: { id: 'proj_1' } })))).toBe(
        `${NOT_ALLOWED} ${READ_REFUSALS.ownProjectOnly}`,
      )
      expect(callOperation).not.toHaveBeenCalled()
    })
  })
})
