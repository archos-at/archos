/**
 * @vitest-environment node
 *
 * What filing the same model again does, and what the workspace then says of its state, against a REAL Postgres:
 *
 *   scripts/rls-test-db.sh --only bff/bim/filed-state.integration.spec.ts
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

let bytes = 'a'
const files = {
  copy: vi.fn(async () => ({ fileId: randomUUID(), contentHash: bytes.repeat(64), fileSize: 12 })),
  upload: vi.fn(),
  forgetFile: vi.fn(),
}
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<object>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ role: 'project-editor' })) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/vlm-capability', () => ({ isVlmConfigured: vi.fn(async () => false) }))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/documents/version-effects', () => ({ runEffects: vi.fn(async () => undefined) }))
vi.mock('@/lib/sharing/directory', async (original) => ({
  ...(await original<object>()),
  resolvePeople: vi.fn(async (_organizationId: string, ids: readonly string[]) => new Map(ids.map((id) => [id, { userId: id, name: id.split('_').at(-1) }]))),
}))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_filed_${Date.now()}`
const sessionOf = (name: string) =>
  ({ userId: `user_filed_${name}`, organizationId: ORG, featureFlags: [], permissions: [] }) as Partial<AuthorizedSession> as AuthorizedSession

describe.skipIf(!url)('a model filed again, against Postgres', () => {
  let uploads: typeof import('@/lib/documents/shelf-upload')
  let states: typeof import('./filed-state')
  let tenant: typeof import('@/lib/db/tenant-context').withTenant
  let database: typeof import('@/lib/db')
  let projectId = ''

  const execute = async <T>(query: ReturnType<typeof sql>, organizationId = ORG): Promise<T[]> =>
    Array.from(await tenant({ organizationId }, () => database.getDb().execute(query))) as unknown as T[]
  const fileModel = (person: string, content: string, name = 'Haus.ifc') => {
    bytes = content
    const file = { name, type: 'application/x-step', size: 12, fileId: randomUUID() }
    return tenant({ organizationId: ORG }, () =>
      uploads.uploadDocument(sessionOf(person), { projectId, folderId: null, file, onConflict: 'replace' }, new Request('https://office.test'))
    )
  }

  const reader = { kind: 'member', userId: 'user_filed_Anna' } as const
  const scanned = () => execute(sql`UPDATE documents SET status = 'completed', screened_hash = content_hash WHERE organization_id = ${ORG}`)
  const current = (documentId: string) => ({ documentId, extractedAt: new Date(), newerVersion: null })

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    vi.stubEnv('REDIS_URL', '')
    database = await import('@/lib/db')
    tenant = (await import('@/lib/db/tenant-context')).withTenant
    uploads = await import('@/lib/documents/shelf-upload')
    states = await import('./filed-state')
    const [project] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Lindengasse', 'seed', ${`c_${randomUUID()}`}) RETURNING id`
    )
    projectId = project.id
  }, 60_000)
  afterAll(() => database?.closeDb())

  it('makes a new version of the same file, keeps its marks, and names the newest state', async () => {
    const first = await fileModel('Anna', 'a')
    const { insertDocumentAnnotations } = await import('@/lib/annotations/repository')
    const mark = { page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null, kind: 'defect' as const, body: 'Sturz fehlt', basis: null, assigneeUserId: null, dueOn: null, anchor: 'view' as const }
    await tenant({ organizationId: ORG }, () =>
      insertDocumentAnnotations({ organizationId: ORG, documentId: first.documentId, versionId: null, authorKind: 'person', createdBy: 'seed', marks: [mark] })
    )
    const readFirst = new Date()
    const second = await fileModel('Ben', 'b')

    expect(second.documentId).toBe(first.documentId)
    const versions = await execute<{ version_number: number; state: string }>(
      sql`SELECT version_number, state FROM document_versions WHERE document_id = ${first.documentId}::uuid ORDER BY version_number`
    )
    expect(versions).toMatchObject([{ version_number: 1, state: 'superseded' }, { version_number: 2, state: 'published' }])
    expect(await execute(sql`SELECT id FROM document_annotations WHERE document_id = ${first.documentId}::uuid`)).toHaveLength(1)
    await scanned()
    expect((await states.filedStates(ORG, reader, [current(first.documentId)])).get(first.documentId)).toMatchObject({ version: 2, by: 'Ben' })

    const stillShown = { documentId: first.documentId, extractedAt: readFirst, newerVersion: 'reading' as const }
    expect((await states.filedStates(ORG, reader, [stillShown])).get(first.documentId)).toMatchObject({ version: 1, by: 'Anna' })
  })

  it('dates a version that came from an open model by when it was taken there, not by when its file arrived', async () => {
    const { documentId } = await fileModel('Anna', 'c', 'Zubau.ifc')
    await scanned()
    const [{ id }] = await execute<{ id: string }>(
      sql`INSERT INTO cad_models (organization_id, project_id, name, document_id, created_by) VALUES (${ORG}, ${projectId}, 'Zubau', ${documentId}, 'anna') RETURNING id`
    )
    await execute(sql`
      INSERT INTO cad_states (organization_id, project_id, model_id, content_hash, frame, elements, occasion, created_by, created_at, version_id)
      SELECT ${ORG}, ${projectId}, ${id}, ${'c'.repeat(64)}, '{}', '{}', 'opened', 'anna', '2026-12-22T18:27:00Z', published_version_id FROM documents WHERE id = ${documentId}`)
    for (const newerVersion of [null, 'reading'] as const) {
      const said = await states.filedStates(ORG, reader, [{ ...current(documentId), newerVersion }])
      expect(said.get(documentId)).toMatchObject({ at: '2026-12-22T18:27:00.000Z', by: 'Anna' })
    }
  })

  it('adds no version for the same bytes once they were read', async () => {
    await scanned()
    expect(await fileModel('Anna', 'b')).toMatchObject({ unchanged: true })
  })

  it('says nothing of a file held back from the reader', async () => {
    const { documentId } = await fileModel('Ben', 'e', 'Held.ifc')
    const seen = async (userId: string) => (await states.filedStates(ORG, { kind: 'member', userId }, [current(documentId)])).size
    expect(await seen('user_filed_Ben')).toBe(1)
    expect(await seen('user_filed_Anna')).toBe(0)
  })

  it('tells another organization nothing', async () => {
    const [{ id }] = await execute<{ id: string }>(sql`SELECT id FROM documents WHERE organization_id = ${ORG} LIMIT 1`)
    expect((await states.filedStates(`${ORG}_other`, reader, [current(id)])).size).toBe(0)
  })
})
