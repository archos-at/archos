/**
 * @vitest-environment node
 *
 * A model's picture against a REAL Postgres: what the job writes, and that it
 * never lands on a model that was read anew while it drew.
 *
 *   bash scripts/rls-test-db.sh --only bff/bim/model-picture-store.integration.spec.ts
 */
import { sql } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bound, shapeParts, type ShapedElement } from './model-shape'

const stored = new Map<string, { home: string; contentType: string; bytes: Uint8Array }>()
const modelShape = vi.fn<() => Promise<Uint8Array>>()

vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: {
    file: async (_organization: string, id: string) => ({ id, home: 'project.p1', media: 'application/x-step', size: 1, sha256: 'a', pages: null, created: '' }),
    upload: async (_organization: string, id: string, sent: { home: string; contentType: string; body: Uint8Array }) => {
      stored.set(id, { home: sent.home, contentType: sent.contentType, bytes: sent.body })
      return { id }
    },
    forgetFile: async (_organization: string, id: string) => void stored.delete(id),
  },
}))
vi.mock('./model-shape-store', () => ({ modelShape }))
vi.mock('@/lib/jobs-queue/orchestrator', async (original) => ({
  ...(await original<typeof import('@/lib/jobs-queue/orchestrator')>()),
  triggerBffJob: vi.fn(async () => undefined),
}))

const url = process.env.TEST_DATABASE_URL
const ORG = `org_bim_picture_${Date.now()}`

const wall: ShapedElement = { globalId: 'wall', ifcType: 'IfcWall', name: null, storeyName: null }
const WALL = bound(
  shapeParts(
    [
      {
        expressId: 1,
        positions: new Float32Array([0, 0, 0, 6, 0, 0, 6, 3, 0, 0, 3, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
        color: [1, 1, 1, 1],
      },
    ],
    new Map([[1, wall]]),
  ),
)

describe('the model-picture suite is not silently skipped in CI', () => {
  it('has a database to run against', () => {
    if (!process.env.RLS_SUITE_REQUIRED) return
    expect(url, 'TEST_DATABASE_URL is unset while RLS_SUITE_REQUIRED is set').toBeTruthy()
  })
})

describe.skipIf(!url)('a model’s picture', () => {
  let extraction: typeof import('./extraction-repository')
  let store: typeof import('./model-picture-store')
  let kept: typeof import('@/lib/files/kept-with-document')
  let database: typeof import('@/lib/db')
  let withPlatformAccess: typeof import('@/lib/db/tenant-context').withPlatformAccess

  const inDatabase = async <Row extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
    Array.from(await withPlatformAccess('seed or read a model-picture fixture', () => database.getDb().execute<Row>(query)))

  const readModel = async (filename: string) => {
    const [{ id }] = await inDatabase<{ id: string }>(sql`
      INSERT INTO documents (organization_id, created_by, filename, file_id, collection_name, status)
      VALUES (${ORG}, 'seed', ${filename}, gen_random_uuid(), 'seed', 'completed')
      RETURNING id
    `)
    return { documentId: id, run: await readAgain(id) }
  }

  const readAgain = async (documentId: string, sourceFileId: string | null = null) => {
    const run = await extraction.startBimModel({ organizationId: ORG, projectId: null, documentId })
    const done = await extraction.completeBimModel({
      run,
      organizationId: ORG,
      summary: { schema: 'IFC4', truncatedAt: null } as never,
      elements: [],
      files: { indexFileId: null, sourceFileId, digestFileId: null },
    })
    return { ...run, replacedFiles: done?.replacedFiles ?? [] }
  }

  const jobsOf = (documentId: string) =>
    inDatabase<{ payload: { modelId: string; documentId: string; runId: string } }>(
      sql`SELECT payload FROM bff_job_queue WHERE kind = 'model_picture' AND payload->>'documentId' = ${documentId}`,
    )

  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    database = await import('@/lib/db')
    withPlatformAccess = (await import('@/lib/db/tenant-context')).withPlatformAccess
    extraction = await import('./extraction-repository')
    store = await import('./model-picture-store')
    kept = await import('@/lib/files/kept-with-document')
  })

  beforeEach(() => {
    stored.clear()
    modelShape.mockReset()
    modelShape.mockResolvedValue(WALL)
  })

  afterAll(async () => {
    await inDatabase(sql`DELETE FROM documents WHERE organization_id = ${ORG}`)
    await database.closeDb()
  })

  it('is queued once, drawn, kept with the document and handed to the run that replaces it', async () => {
    const { documentId, run } = await readModel('house.ifc')
    const asked = await store.pictureOfDocument(ORG, documentId)
    expect(asked).toEqual({ state: 'to_draw', modelId: run.modelId, runId: run.runId })

    await store.queueModelPicture(ORG, documentId, run)
    await store.queueModelPicture(ORG, documentId, run)
    const jobs = await jobsOf(documentId)
    expect(jobs).toHaveLength(1)

    await store.runModelPictureJob(ORG, jobs[0].payload)

    const [[fileId, picture]] = [...stored]
    expect(await store.pictureOfDocument(ORG, documentId)).toEqual({ state: 'drawn', fileId })
    expect(picture).toMatchObject({ home: 'project.p1', contentType: store.MODEL_PICTURE_TYPE })
    expect(await sharp(picture.bytes).metadata()).toMatchObject({ format: 'webp', width: 800, height: 450, hasAlpha: true })
    expect(await kept.blobsKeptWithDocument(ORG, documentId)).toEqual([fileId])

    const again = await extraction.startBimModel({ organizationId: ORG, projectId: null, documentId })
    expect(again.replacedFiles).toEqual([fileId])
    expect(await store.pictureOfDocument(ORG, documentId)).toEqual({ state: 'none' })
  })

  it('stays while a newer version is read, and then makes room for that one’s', async () => {
    const { documentId } = await readModel('served.ifc')
    const source = crypto.randomUUID()
    const run = await readAgain(documentId, source)
    await store.runModelPictureJob(ORG, { documentId, modelId: run.modelId, runId: run.runId })
    const drawn = await store.pictureOfDocument(ORG, documentId)
    expect(drawn).toEqual({ state: 'drawn', fileId: [...stored.keys()][0] })

    await extraction.startBimModel({ organizationId: ORG, projectId: null, documentId })
    expect(await store.pictureOfDocument(ORG, documentId)).toEqual(drawn)

    const newer = await readAgain(documentId, crypto.randomUUID())
    expect(newer.replacedFiles.sort()).toEqual([source, ...stored.keys()].sort())
    expect(await store.pictureOfDocument(ORG, documentId)).toEqual({ state: 'to_draw', modelId: run.modelId, runId: newer.runId })
  })

  it('is out of another organization’s reach', async () => {
    const { documentId } = await readModel('theirs.ifc')
    expect(await store.pictureOfDocument(`${ORG}_other`, documentId)).toEqual({ state: 'none' })
  })

  it('is not asked for again when there was nothing to draw', async () => {
    modelShape.mockResolvedValue(bound([]))
    const { documentId, run } = await readModel('empty.ifc')

    await store.runModelPictureJob(ORG, { documentId, modelId: run.modelId, runId: run.runId })

    expect(stored.size).toBe(0)
    expect(await store.pictureOfDocument(ORG, documentId)).toEqual({ state: 'none' })
  })

  it('is thrown away when the model was read anew while it was drawn', async () => {
    const { documentId, run } = await readModel('replaced.ifc')
    let newer: Awaited<ReturnType<typeof readAgain>> | undefined
    modelShape.mockImplementation(async () => {
      newer = await readAgain(documentId)
      return WALL
    })

    await store.runModelPictureJob(ORG, { documentId, modelId: run.modelId, runId: run.runId })

    expect(stored.size).toBe(0)
    expect(await store.pictureOfDocument(ORG, documentId)).toEqual({ state: 'to_draw', modelId: run.modelId, runId: newer?.runId })
  })
})
