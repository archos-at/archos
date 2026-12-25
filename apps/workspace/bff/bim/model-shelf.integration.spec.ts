/**
 * @vitest-environment node
 *
 * Which models a project can see, against a REAL Postgres.
 *
 * `listBimModels(..., { includeOfficeShelf: true })` is the predicate behind three
 * surfaces: the project's model list, the agent's model resolution
 * (the pinned `bim-model-query`), and the revision series a compliance
 * confirmation is scoped to. It used to spell "the org-wide Archiv" as
 * `project_id IS NULL`, which was an exact description of the Archiv for
 * exactly as long as the Archiv was the only project-less shelf.
 *
 * ADR-0047 Phase 2 added a second one. A file dropped into a chat is
 * `scope = 'session'` with a NULL project and goes through the same extraction
 * dispatcher, so every IFC anyone attached to a private conversation became a
 * row this predicate returned — to every project in the organization, and to
 * the agent in every other conversation. Filename, storey counts, floor area,
 * and a model id that the query and source routes would then serve.
 *
 * A mock cannot show that: the thing under test is the SQL. So this runs
 * against the real migration chain, through the restricted runtime role, like
 * the rest of the BIM SQL suite (ADR-0041, `task db:test:rls`).
 *
 *   bash scripts/rls-test-db.sh --only bff/bim/model-shelf.integration.spec.ts
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { REVIEWER_READER } from '@/lib/documents/document-reader'


const url = process.env.TEST_DATABASE_URL
const ORG = `org_shelf_${Date.now()}`

describe('the model-shelf suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(
      url,
      'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set, so the ' +
        'model-shelf suite skipped and nothing verified the SQL. Check `task db:test:rls`.'
    ).toBeTruthy()
  })
})

describe.skipIf(!url)('listBimModels shelf scoping', () => {
  let listBimModels: typeof import('./repository').listBimModels
  let closeDb: typeof import('@/lib/db').closeDb

  const models: { project: string; otherProject: string; officeShelf: string; session: string } = {
    project: '',
    otherProject: '',
    officeShelf: '',
    session: '',
  }
  let PROJECT: string
  let OTHER_PROJECT: string
  let REVISED_PROJECT: string

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const { getDb, closeDb: close } = await import('@/lib/db')
    const { withPlatformAccess } = await import('@/lib/db/tenant-context')
    const repository = await import('./repository')
    listBimModels = repository.listBimModels
    closeDb = close
    const db = getDb()

    const seedProject = async (name: string): Promise<string> => {
      const rows = await withPlatformAccess('seed a project', () =>
        db.execute<{ id: string }>(sql`
          INSERT INTO projects (organization_id, name, collection_name, created_by)
          VALUES (${ORG}, ${name}, ${`proj_${name}`}, 'seed')
          RETURNING id
        `)
      )
      return Array.from(rows)[0].id
    }

    const seedConversation = async (id: string): Promise<string> => {
      await withPlatformAccess('seed a conversation', () =>
        db.execute(sql`
          INSERT INTO conversations (id, organization_id, created_by)
          VALUES (${id}, ${ORG}, 'seed')
        `)
      )
      return id
    }

    const seedDocument = async (input: {
      filename: string
      scope: 'project' | 'office_shelf' | 'session'
      projectId: string | null
      conversationId: string | null
    }): Promise<string> => {
      const rows = await withPlatformAccess('seed a document', () =>
        db.execute<{ id: string }>(sql`
          INSERT INTO documents
            (organization_id, created_by, filename, file_id, collection_name, status,
             scope, project_id, conversation_id)
          VALUES
            (${ORG}, 'seed', ${input.filename}, gen_random_uuid(), 'seed', 'completed',
             ${input.scope}, ${input.projectId}::uuid, ${input.conversationId})
          RETURNING id
        `)
      )
      return Array.from(rows)[0].id
    }

    const seedModel = async (documentId: string, projectId: string | null): Promise<string> => {
      const rows = await withPlatformAccess('seed a model', () =>
        db.execute<{ id: string }>(sql`
          INSERT INTO bim_models (organization_id, project_id, document_id, status)
          VALUES (${ORG}, ${projectId}::uuid, ${documentId}::uuid, 'ready')
          RETURNING id
        `)
      )
      return Array.from(rows)[0].id
    }

    PROJECT = await seedProject('haus-a')
    OTHER_PROJECT = await seedProject('haus-b')
    const conversation = await seedConversation(`s_shelf_${Date.now()}`)

    models.project = await seedModel(
      await seedDocument({
        filename: 'projekt.ifc',
        scope: 'project',
        projectId: PROJECT,
        conversationId: null,
      }),
      PROJECT
    )
    models.otherProject = await seedModel(
      await seedDocument({
        filename: 'anderes-projekt.ifc',
        scope: 'project',
        projectId: OTHER_PROJECT,
        conversationId: null,
      }),
      OTHER_PROJECT
    )
    models.officeShelf = await seedModel(
      await seedDocument({
        filename: 'buero-archiv.ifc',
        scope: 'office_shelf',
        projectId: null,
        conversationId: null,
      }),
      null
    )
    models.session = await seedModel(
      await seedDocument({
        filename: 'privater-chat.ifc',
        scope: 'session',
        projectId: null,
        conversationId: conversation,
      }),
      null
    )

    REVISED_PROJECT = await seedProject('haus-c')
    const seedRevision = async (filename: string, cameIn: string, lastRead: string): Promise<string> => {
      const documentId = await seedDocument({ filename, scope: 'project', projectId: REVISED_PROJECT, conversationId: null })
      const modelId = await seedModel(documentId, REVISED_PROJECT)
      await withPlatformAccess('date a revision', async () => {
        await db.execute(sql`UPDATE documents SET created_at = ${cameIn}::timestamptz WHERE id = ${documentId}::uuid`)
        await db.execute(sql`UPDATE bim_models SET updated_at = ${lastRead}::timestamptz WHERE id = ${modelId}::uuid`)
      })
      return documentId
    }
    await seedRevision('haus_v1.ifc', '2026-01-01T09:00:00Z', '2026-06-01T09:00:00Z')
    await seedRevision('haus_v2.ifc', '2026-02-01T09:00:00Z', '2026-02-01T09:05:00Z')
    const replaced = await seedRevision('halle.ifc', '2025-12-01T09:00:00Z', '2026-03-01T09:05:00Z')
    await withPlatformAccess('replace a file', () =>
      db.execute(sql`
        WITH version AS (
          INSERT INTO document_versions
            (organization_id, document_id, project_id, version_number, state, origin, file_id, created_by, created_at)
          VALUES
            (${ORG}, ${replaced}::uuid, ${REVISED_PROJECT}::uuid, 2, 'published', 'upload', gen_random_uuid(), 'seed',
             '2026-03-01T09:00:00Z')
          RETURNING id, document_id
        )
        UPDATE documents SET published_version_id = version.id FROM version WHERE documents.id = version.document_id
      `)
    )
  }, 60_000)

  afterAll(async () => {
    await closeDb?.()
  })

  it('gives a project its own models and the Archiv’s, and nobody else’s', async () => {
    const listed = await listBimModels(ORG, { projectId: PROJECT, includeOfficeShelf: true, reader: REVIEWER_READER })
    const ids = listed.map((model) => model.id).sort()

    expect(ids).toEqual([models.officeShelf, models.project].sort())
  })

  it('never hands a private chat’s model to a project', async () => {
    const listed = await listBimModels(ORG, { projectId: PROJECT, includeOfficeShelf: true, reader: REVIEWER_READER })

    expect(listed.map((model) => model.filename)).not.toContain('privater-chat.ifc')
    expect(listed.map((model) => model.id)).not.toContain(models.session)
  })

  it('never hands a private chat’s model to a project-less caller either', async () => {
    const listed = await listBimModels(ORG, { projectId: null, includeOfficeShelf: true, reader: REVIEWER_READER })

    expect(listed.map((model) => model.id)).toEqual([models.officeShelf])
  })

  it('lists by when a file came in, whichever model was read last', async () => {
    const listed = await listBimModels(ORG, { projectId: REVISED_PROJECT, reader: REVIEWER_READER })

    expect(listed.map((model) => [model.filename, model.arrivedAt])).toEqual([
      ['halle.ifc', new Date('2026-03-01T09:00:00Z')],
      ['haus_v2.ifc', new Date('2026-02-01T09:00:00Z')],
      ['haus_v1.ifc', new Date('2026-01-01T09:00:00Z')],
    ])
  })

  it('keeps a project’s own scoping exact when the Archiv is not included', async () => {
    const listed = await listBimModels(ORG, { projectId: OTHER_PROJECT, reader: REVIEWER_READER })

    expect(listed.map((model) => model.id)).toEqual([models.otherProject])
  })
})
