/**
 * @vitest-environment node
 *
 *   scripts/rls-test-db.sh --only bff/documents/model-facts.integration.spec.ts
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { memberReader } from './document-reader'

vi.mock('@/lib/sharing/directory', async (original) => ({
  ...(await original<object>()),
  resolvePeople: vi.fn(async (_organizationId: string, ids: readonly string[]) => new Map(ids.map((id) => [id, { userId: id, name: 'Anna' }]))),
}))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_model_facts_${Date.now()}`
const OTHER_ORG = `${ORG}_other`

describe.skipIf(!url)('what a listed model file is, against Postgres', () => {
  let tenant: typeof import('@/lib/db/tenant-context').withTenant
  let database: typeof import('@/lib/db')
  let withModelFacts: typeof import('./model-facts').withModelFacts
  let versionsCopiedAt: typeof import('./model-facts').versionsCopiedAt
  let projectId = ''

  const execute = async <T>(query: ReturnType<typeof sql>, organizationId = ORG): Promise<T[]> =>
    Array.from(await tenant({ organizationId }, () => database.getDb().execute(query))) as unknown as T[]

  const file = async (model: { status: string; newer?: string } | null, filename = `${randomUUID()}.ifc`) => {
    const [{ id }] = await execute<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status, screening_outcome, scope, project_id)
      VALUES (${ORG}, 'anna', ${filename}, gen_random_uuid(), 'facts', 'pending', 'clean', 'project', ${projectId}) RETURNING id`)
    if (model) {
      await execute(sql`
        INSERT INTO bim_models (organization_id, project_id, document_id, status, newer_version)
        VALUES (${ORG}, ${projectId}, ${id}, ${model.status}, ${model.newer ?? null})`)
    }
    return { id, status: 'pending', filename, publishedVersionId: randomUUID() as string | null, inFlight: { stage: 'queued' } as const }
  }
  const copyOf = async (documentId: string, versionId: string) => {
    const [{ id }] = await execute<{ id: string }>(sql`
      INSERT INTO cad_models (organization_id, project_id, name, document_id, created_by) VALUES (${ORG}, ${projectId}, 'Haus', ${documentId}, 'anna') RETURNING id`)
    await tenant({ organizationId: ORG, userId: 'anna' }, () =>
      database.getDb().execute(sql`
        INSERT INTO cad_project_links (organization_id, user_id, project_key, project_id, model_id, shares)
        VALUES (${ORG}, 'anna', ${id.replaceAll('-', '').padEnd(64, '0')}, ${projectId}, ${id}, true)`)
    )
    await execute(sql`
      INSERT INTO cad_states (organization_id, project_id, model_id, content_hash, frame, elements, occasion, created_by, created_at, version_id)
      VALUES (${ORG}, ${projectId}, ${id}, ${'a'.repeat(64)}, '{}', '{}', 'opened', 'anna', '2026-12-22T18:27:00Z', ${versionId})`)
  }

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    tenant = (await import('@/lib/db/tenant-context')).withTenant
    database = await import('@/lib/db')
    ;({ withModelFacts, versionsCopiedAt } = await import('./model-facts'))
    const [project] = await execute<{ id: string }>(
      sql`INSERT INTO projects (organization_id, name, created_by, collection_name) VALUES (${ORG}, 'Haus', 'anna', 'facts') RETURNING id`
    )
    projectId = project.id
  })

  afterAll(async () => {
    await execute(sql`DELETE FROM projects WHERE organization_id = ${ORG}`)
    vi.unstubAllEnvs()
  })

  it('stops saying a model is being read once the building is, whatever its text still waits for', async () => {
    const rows = [await file({ status: 'ready' }), await file({ status: 'pending' }), await file({ status: 'ready', newer: 'reading' }), await file(null)]
    const told = await withModelFacts(ORG, rows)
    expect(told.map(({ inFlight }) => inFlight?.stage)).toEqual(['model-read', 'queued', 'queued', 'queued'])
  })

  it('names the copy of an open model, also under a version somebody put over it, and says when copying stopped', async () => {
    const copied = await file(null)
    const replaced = await file(null)
    await copyOf(copied.id, copied.publishedVersionId as string)
    await copyOf(replaced.id, randomUUID())
    const told = await withModelFacts(ORG, [copied, replaced])
    const standing = { newest: { at: '2026-12-22T18:27:00.000Z', by: 'Anna' }, copying: { kind: 'on', since: expect.any(String) }, answers: { kind: 'not-read' } }
    expect(told.map(({ modelCopy }) => modelCopy)).toEqual([{ name: 'Haus', standing }, { name: 'Haus', standing }])

    await execute(sql`UPDATE cad_models SET paused_at = '2026-12-22T19:00:00Z', paused_by = 'anna' WHERE document_id = ${copied.id}`)
    const [ended] = await withModelFacts(ORG, [copied])
    expect(ended.modelCopy).toEqual({ name: 'Haus', standing: { ...standing, copying: { kind: 'paused', since: '2026-12-22T19:00:00.000Z', by: 'Anna' } } })
  })

  it('says of each version whether it came by itself and when, to its own office only', async () => {
    const copied = await file(null)
    const [byItself, byHand] = [{ id: copied.publishedVersionId as string }, { id: randomUUID() }]
    await copyOf(copied.id, byItself.id)
    expect([...(await versionsCopiedAt(ORG, copied, [byItself, byHand]))]).toEqual([[byItself.id, new Date('2026-12-22T18:27:00Z')]])
    expect((await versionsCopiedAt(OTHER_ORG, copied, [byItself, byHand])).size).toBe(0)
  })

  it('tells another office nothing', async () => {
    const copied = await file({ status: 'ready' })
    await copyOf(copied.id, copied.publishedVersionId as string)
    expect(await withModelFacts(OTHER_ORG, [copied])).toEqual([{ ...copied, modelCopy: null }])
  })

  it('counts a read model among the read files of its folder', async () => {
    const { summarizeShelfFolders } = await import('./repository/shelf-reads')
    const { projectShelf } = await import('./shelf')
    const [tally] = await summarizeShelfFolders(projectShelf(projectId), ORG, { reader: memberReader('anna') })
    expect(tally.readable).toBe(2)
    expect(tally.readable + tally.reading).toBe(tally.total)
  })
})
