/**
 * @vitest-environment node
 *
 * What besides the open model may be done on the standing yes, through the agent's own door, against a REAL Postgres:
 *
 *   scripts/rls-test-db.sh --only bff/autonomy/plain.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ownTurn } from './testing/own-turn'
import type { DecisionFacts } from './wire'

vi.mock('@/lib/authz/projects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/authz/projects')>()),
  requireProjectAccess: vi.fn(async () => ({ role: 'project-manager', closed: false, readsBecauseClosed: false })),
}))
const readers = vi.hoisted(() => ({ of: (_folderId: string | null): 'everyone' | 'few' => 'everyone' }))
vi.mock('@/lib/authz/folder-access', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/authz/folder-access')>()
  return {
    ...actual,
    getProjectFolderAccess: async (...args: Parameters<typeof actual.getProjectFolderAccess>) => ({
      ...(await actual.getProjectFolderAccess(...args)),
      canRead: () => true,
      canWrite: () => true,
      collectionFor: (folderId: string | null) => readers.of(folderId),
    }),
  }
})
vi.mock('@/lib/authz/feature-flags', async (importOriginal) => ({ ...(await importOriginal<object>()), requireAutomationEnabled: () => null }))
vi.mock('@/lib/authz/project-membership', async (importOriginal) => ({ ...(await importOriginal<object>()), lookupSubjectMembership: vi.fn(async () => null) }))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://127.0.0.1:9' }))
vi.mock('@/lib/sharing/access', async (importOriginal) => ({ ...(await importOriginal<object>()), requireResourceAccess: vi.fn(async () => ({ role: 'editor' })) }))
vi.mock('@/lib/auth/pinned-session', async (importOriginal) => ({ ...(await importOriginal<object>()), membershipNow: vi.fn(async () => 'member') }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn(async () => new Map()) }))
vi.mock('@/lib/proposals/attention', () => ({ onProposalCreated: vi.fn(async () => undefined), onProposalDecided: vi.fn(async () => undefined) }))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_plain_${Date.now()}`
const ANNA = {
  userId: 'user_plain_anna', organizationId: ORG, email: 'anna@example.test', name: null, accessToken: '', organizationMembershipId: 'om_anna',
  role: 'admin', roles: ['admin'], permissions: ['org:office_shelf:manage'], featureFlags: null,
} as unknown as AuthorizedSession

interface Row extends Record<string, unknown> {
  id: string
  status: string
  decision_source: string | null
  decision_facts: DecisionFacts | null
}

describe.skipIf(!url)('plain work on the standing yes, against Postgres', () => {
  let door: typeof import('@/lib/agent-api/discovery-call')
  let standing: typeof import('@/lib/proposals/standing-yes')
  let modes: typeof import('./service')
  let decisions: typeof import('@/lib/projects/proposal-decision-rows')
  let withTenant: typeof import('@/lib/db/tenant-context').withTenant
  let db: ReturnType<typeof import('@/lib/db').getDb>
  let projectId = ''
  let chat = ''
  let plans = ''
  let permits = ''

  const asAnna = <T>(run: () => Promise<T>): Promise<T> => withTenant({ organizationId: ORG, userId: ANNA.userId }, run)
  const execute = async <T>(query: ReturnType<typeof sql>): Promise<T[]> => Array.from((await asAnna(async () => db.execute(query))) as unknown as Iterable<T>)
  const switchTo = (mode: 'ask' | 'report') => asAnna(() => modes.chooseWorkMode(ANNA, mode, new Request('https://office.test')))

  async function call(name: string, input: Record<string, unknown>) {
    const answer = await asAnna(() => door.callOperationTool({ principal: ownTurn(ANNA, chat, projectId) }, { name, input }))
    const [row] = await execute<Row>(sql`SELECT * FROM proposed_changes ORDER BY created_at DESC LIMIT 1`)
    if (!row) throw new Error(JSON.stringify(answer.content))
    return { said: answer.content.map((part) => (part as { text?: string }).text ?? '').join('\n'), row }
  }
  const decided = () => asAnna(() => decisions.listRecentDecidedProposals(projectId, ORG, 1))
  const back = (id: string) => asAnna(() => standing.takeBackProposal(ANNA, id))
  const reasons = (row: Row) => row.decision_facts?.asks.map(({ code }) => code)
  const DONE = { status: 'applied', decision_source: 'mode', decision_facts: { asks: [], measured: 'as_announced' } }

  async function folder(name: string): Promise<string> {
    const [made] = await execute<{ id: string }>(
      sql`INSERT INTO project_folders (organization_id, project_id, parent_id, name, path) VALUES (${ORG}, ${projectId}::uuid, NULL, ${name}, ${name}) RETURNING id`
    )
    return made.id
  }
  async function file(filename: string, folderId: string | null): Promise<string> {
    const id = randomUUID()
    const { insertDocument } = await import('@/lib/documents/repository')
    await asAnna(() =>
      insertDocument({
        id, organizationId: ORG, projectId, scope: 'project', createdBy: ANNA.userId, filename, displayName: null,
        fileId: randomUUID(), collectionName: `c_${ORG}`, folderId, status: 'completed',
      } as never)
    )
    return id
  }
  const documentNow = async (id: string) => (await execute<{ folder_id: string | null; display_name: string | null }>(sql`SELECT folder_id, display_name FROM documents WHERE id = ${id}::uuid`))[0]

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    withTenant = (await import('@/lib/db/tenant-context')).withTenant
    db = (await import('@/lib/db')).getDb()
    door = await import('@/lib/agent-api/discovery-call')
    standing = await import('@/lib/proposals/standing-yes')
    modes = await import('./service')
    decisions = await import('@/lib/projects/proposal-decision-rows')
    await execute(sql`INSERT INTO organizations (workos_organization_id) VALUES (${ORG})`)
    const [project] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', ${ANNA.userId}, ${`c_${ORG}`}) RETURNING id`
    )
    projectId = project.id
    plans = await folder('Pläne')
    permits = await folder('Einreichung')
  })
  beforeEach(async () => {
    chat = `conv_plain_${randomUUID()}`
    readers.of = () => 'everyone'
    await execute(sql`INSERT INTO conversations (id, organization_id, created_by, project_id, visibility) VALUES (${chat}, ${ORG}, ${ANNA.userId}, ${projectId}::uuid, 'private')`)
    await execute(sql`DELETE FROM proposed_changes`)
    await switchTo('report')
  })
  afterAll(() => vi.unstubAllEnvs())

  it('renames a document and gives it its old name back', async () => {
    const id = await file('Schnitt A-A.pdf', plans)
    const { said, row } = await call('document-update', { act: 'rename', id, displayName: 'Schnitt Stiegenhaus' })
    expect(row).toMatchObject(DONE)
    expect(said).toContain('what was asked for is confirmed')
    expect((await documentNow(id)).display_name).toBe('Schnitt Stiegenhaus')
    expect(await decided()).toMatchObject([{ id: row.id, takenBack: false }])
    await back(row.id)
    expect((await documentNow(id)).display_name).toBeNull()
    expect(await decided()).toMatchObject([{ id: row.id, status: 'applied', takenBack: true }])
  })

  it('leaves a name alone that somebody changed since', async () => {
    const id = await file('Grundriss EG.pdf', plans)
    const { row } = await call('document-update', { act: 'rename', id, displayName: 'EG' })
    await execute(sql`UPDATE documents SET display_name = 'Erdgeschoß' WHERE id = ${id}::uuid`)
    await expect(back(row.id)).rejects.toMatchObject({ status: 409, details: { reason: 'proposal-changed-since' } })
    expect((await documentNow(id)).display_name).toBe('Erdgeschoß')
  })

  it('files a document in another folder and back again', async () => {
    const id = await file('Lageplan.pdf', plans)
    const { row } = await call('document-update', { act: 'move', id, folderId: permits })
    expect(row).toMatchObject(DONE)
    expect((await documentNow(id)).folder_id).toBe(permits)
    await back(row.id)
    expect((await documentNow(id)).folder_id).toBe(plans)
  })

  it('asks before other people could open it, and before it says what happens to a file of the same name', async () => {
    const id = await file('Kostenschätzung.pdf', plans)
    readers.of = (folderId) => (folderId === permits ? 'few' : 'everyone')
    const { row } = await call('document-update', { act: 'move', id, folderId: permits, onConflict: 'replace' })
    expect(reasons(row)).toEqual(['changes_readers', 'renames_on_clash'])
    expect((await documentNow(id)).folder_id).toBe(plans)
  })

  it('makes a folder, takes it back while it is empty, and leaves it once something is in it', async () => {
    const { row } = await call('folder-change', { act: 'create', shelf: projectId, name: 'Behörde' })
    expect(row).toMatchObject(DONE)
    await back(row.id)
    expect(await execute(sql`SELECT 1 FROM project_folders WHERE name = 'Behörde' AND deleted_at IS NULL`)).toEqual([])
    const second = (await call('folder-change', { act: 'create', shelf: projectId, name: 'Statik' })).row
    const [{ id: made }] = await execute<{ id: string }>(sql`SELECT id FROM project_folders WHERE name = 'Statik'`)
    await file('Bewehrung.pdf', made)
    await expect(back(second.id)).rejects.toMatchObject({ status: 409, details: { reason: 'proposal-changed-since' } })
  })

  it('writes a task down, and asks for one that would run by itself', async () => {
    const task = { act: 'create', id: projectId, name: 'Flächen prüfen', prompt: 'Prüfe die Flächen.' }
    const { row } = await call('task-change', task)
    expect(row).toMatchObject(DONE)
    await back(row.id)
    expect(await execute(sql`SELECT 1 FROM task_definitions WHERE organization_id = ${ORG}`)).toEqual([])
    const weekly = await call('task-change', { ...task, name: 'Wöchentlich', scheduleCron: '0 7 * * 1' })
    expect(reasons(weekly.row)).toEqual(['comes_back'])
  })

  it('keeps a search for the person, and asks for one the whole office would see', async () => {
    const search = { act: 'saved-search-create', name: 'Brandschutz', scope: {}, query: { text: 'EI 90' } }
    const { row } = await call('preference-change', search)
    expect(row).toMatchObject(DONE)
    await back(row.id)
    expect(await execute(sql`SELECT 1 FROM saved_searches WHERE organization_id = ${ORG}`)).toEqual([])
    expect(reasons((await call('preference-change', { ...search, name: 'Büro', shared: true })).row)).toEqual(['changes_for_office'])
  })

  it('asks for whatever has no facts of its own', async () => {
    const id = await file('Alt.pdf', plans)
    const { row, said } = await call('document-update', { act: 'delete-permanently', id })
    expect(row).toMatchObject({ status: 'proposed', decision_source: null, decision_facts: { asks: [{ code: 'always_asks' }] } })
    expect(said).toContain('Waits for the person')
  })

  it('leaves everything as it is when the folder already holds a file of that name, and calls that no miss', async () => {
    const id = await file('Ansicht Nord.pdf', plans)
    await file('Ansicht Nord.pdf', permits)
    const { said, row } = await call('document-update', { act: 'move', id, folderId: permits })
    expect(row).toMatchObject({ status: 'failed', decision_source: 'mode', decision_facts: { measured: 'nothing_changed' } })
    expect(row.decision_facts?.takenBack).toBeUndefined()
    expect(said).toContain('NOT done')
    expect((await documentNow(id)).folder_id).toBe(plans)
    expect(await asAnna(() => modes.workModeView(ANNA))).toEqual({ mode: 'report', allowed: true })
  })

  it('takes nothing back twice, whichever window is faster', async () => {
    const { row } = await call('folder-change', { act: 'create', shelf: projectId, name: 'Fotos' })
    const pressed = await Promise.allSettled([back(row.id), back(row.id)])
    expect(pressed.map(({ status }) => status)).toContain('fulfilled')
    await expect(back(row.id)).rejects.toMatchObject({ status: 409, details: { reason: 'proposal-not-revertible' } })
    expect(await execute(sql`SELECT 1 FROM project_folders WHERE name = 'Fotos' AND deleted_at IS NULL`)).toEqual([])
  })
})
