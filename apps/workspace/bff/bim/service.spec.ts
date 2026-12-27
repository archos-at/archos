/**
 * @vitest-environment node
 */

import { gunzipSync, gzipSync } from 'node:zlib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createZip } from './zip'

interface StoredFile {
  id: string
  home: string
  contentType: string
  bytes: Uint8Array
}

const UPLOAD = '11111111-1111-4111-8111-111111111111'
const HOME = 'project.p1'

const stored: StoredFile[] = []
const forgotten: string[] = []
let upload: Uint8Array | null = null
let uploadSize: number | null = null
let refuseType: string | null = null

vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: {
    file: vi.fn(async (_organization: string, id: string) =>
      id === UPLOAD && upload ? { id, home: HOME, media: 'application/x-step', size: uploadSize ?? upload.byteLength, sha256: 'a', pages: null, created: '' } : null
    ),
    bytes: vi.fn(async (_organization: string, id: string) => {
      const held = id === UPLOAD ? upload : (stored.find((file) => file.id === id)?.bytes ?? null)
      if (!held) throw new Error(`no file ${id}`)
      return new Response(held as BodyInit)
    }),
    upload: vi.fn(async (_organization: string, id: string, sent: { home: string; contentType: string; body: Uint8Array }) => {
      if (refuseType === sent.contentType) throw new Error('the file service is unavailable')
      stored.push({ id, home: sent.home, contentType: sent.contentType, bytes: new Uint8Array(sent.body) })
      return { id }
    }),
    forgetFile: vi.fn(async (_organization: string, id: string) => {
      forgotten.push(id)
    }),
  },
}))

const declareDocuments = vi.fn(async (_organization: string, _documents: readonly string[], _declaring?: { priority?: string }) => [])
vi.mock('@/lib/files/declaration', () => ({ declareDocuments }))

const queueModelPicture = vi.fn(async (_organization: string, _document: string, _model: unknown): Promise<void> => undefined)
vi.mock('./model-picture-store', () => ({ queueModelPicture }))

interface Completed {
  run: unknown
  elements: unknown[]
  files: { indexFileId: string | null; sourceFileId: string | null; digestFileId: string | null }
}

const started: unknown[] = []
const completed: Completed[] = []
const failed: Array<{ modelId: string; runId: string; reason: string }> = []
let rowStillHeld = true
let replacedFiles: string[] = []
let servedFiles: string[] = []

vi.mock('./extraction-repository', () => ({
  startBimModel: async (input: unknown) => {
    started.push(input)
    return { modelId: 'model-1', runId: 'run-1', replacedFiles }
  },
  completeBimModel: async (input: Completed) => {
    completed.push(input)
    return rowStillHeld ? { replacedFiles: servedFiles } : null
  },
  failBimModel: async (run: { modelId: string; runId: string }, _org: string, reason: string) => {
    failed.push({ modelId: run.modelId, runId: run.runId, reason })
    return rowStillHeld
  },
}))

const { MODEL_SOURCE_TYPE, readModelSource, runBimExtraction } = await import('./service')

const VALID_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('haus-a.ifc','2026-01-01T00:00:00',(''),(''),'t','t','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0TestServiceProject01',$,'Haus A',$,$,$,$,$,$);
#2=IFCBUILDINGSTOREY('0TestServiceStorey01',$,'Erdgeschoss',$,$,$,$,$,.ELEMENT.,0.);
#3=IFCWALL('0TestServiceWall00001',$,'Aussenwand',$,$,$,$,'W-1',.SOLIDWALL.);
#4=IFCRELCONTAINEDINSPATIALSTRUCTURE('0TestServiceCont0001',$,$,$,(#3),#2);
ENDSEC;
END-ISO-10303-21;
`

const text = (value: string): Uint8Array => new TextEncoder().encode(value)
const ofType = (contentType: string): StoredFile | undefined => stored.find((file) => file.contentType === contentType)
const read = (file: StoredFile | undefined): string => new TextDecoder().decode(file?.bytes)

function baseInput() {
  return { organizationId: 'org_1', projectId: 'p1', documentId: 'd1', filename: 'haus-a.ifc', fileId: UPLOAD, priority: 'normal' as const }
}

beforeEach(() => {
  stored.length = 0
  forgotten.length = 0
  started.length = 0
  completed.length = 0
  failed.length = 0
  rowStillHeld = true
  replacedFiles = []
  servedFiles = []
  upload = text(VALID_IFC)
  uploadSize = null
  refuseType = null
  declareDocuments.mockClear()
  declareDocuments.mockResolvedValue([])
  queueModelPicture.mockReset()
  queueModelPicture.mockResolvedValue(undefined)
})

describe('runBimExtraction', () => {
  it('has the picture of the model it read drawn', async () => {
    await runBimExtraction(baseInput())

    expect(queueModelPicture).toHaveBeenCalledTimes(1)
    expect(queueModelPicture).toHaveBeenCalledWith('org_1', 'd1', expect.objectContaining({ modelId: 'model-1', runId: 'run-1' }))
  })

  it('queues no picture for a model another run has taken over', async () => {
    rowStillHeld = false

    await runBimExtraction(baseInput()).catch(() => undefined)

    expect(queueModelPicture).not.toHaveBeenCalled()
  })

  it('keeps the model it read when its picture cannot be queued', async () => {
    queueModelPicture.mockRejectedValue(new Error('the queue is away'))

    expect(await runBimExtraction(baseInput())).toMatchObject({ status: 'ready' })
    expect(forgotten).toEqual([])
  })

  it('reads the upload from the file service, persists the model and declares its document at the priority its read was asked at', async () => {
    const outcome = await runBimExtraction(baseInput())

    expect(outcome).toMatchObject({ modelId: 'model-1', status: 'ready', elementCount: 1 })
    expect(started[0]).toMatchObject({ organizationId: 'org_1', projectId: 'p1', documentId: 'd1' })
    expect(completed[0].elements).toHaveLength(1)
    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['d1'], { priority: 'normal' })
  })

  it('declares the digest of a model read in bulk at bulk', async () => {
    await runBimExtraction({ ...baseInput(), priority: 'bulk' })

    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['d1'], { priority: 'bulk' })
  })

  it('stores the index, the digest and the source as three files in the home of the upload, and names them on the model', async () => {
    await runBimExtraction(baseInput())

    expect(stored).toHaveLength(3)
    expect(stored.map((file) => file.home)).toEqual([HOME, HOME, HOME])
    expect(completed[0].files).toEqual({
      indexFileId: ofType('application/json')?.id,
      digestFileId: ofType('text/markdown')?.id,
      sourceFileId: ofType(MODEL_SOURCE_TYPE)?.id,
    })
    expect(new Set(stored.map((file) => file.id)).size).toBe(3)
  })

  it('writes the digest as markdown so the service reads it as text', async () => {
    await runBimExtraction(baseInput())

    expect(read(ofType('text/markdown'))).toContain('# BIM-Modell: Haus A')
    expect(JSON.parse(read(ofType('application/json')))).toMatchObject({ schema: 'IFC4' })
  })

  it('forgets the files of the run before it', async () => {
    replacedFiles = ['old-index', 'old-source', 'old-digest']

    await runBimExtraction(baseInput())

    expect(forgotten).toEqual(['old-index', 'old-source', 'old-digest'])
  })

  it('forgets the files of the version it served meanwhile only once the new one is ready', async () => {
    servedFiles = ['served-source']
    upload = text('this is not an IFC file')
    await runBimExtraction(baseInput())
    expect(forgotten).toEqual([])

    upload = text(VALID_IFC)
    await runBimExtraction(baseInput())
    expect(forgotten).toEqual(['served-source'])
  })

  it('records a failure instead of throwing when the bytes are not IFC', async () => {
    upload = text('this is not an IFC file')

    const outcome = await runBimExtraction(baseInput())

    expect(outcome.status).toBe('failed')
    expect(failed[0]).toMatchObject({ modelId: 'model-1', runId: 'run-1' })
    expect(failed[0].reason).toContain('keine gültige IFC-Datei')
    expect(completed).toHaveLength(0)
    expect(stored).toHaveLength(0)
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('refuses an upload above the extraction limit before it reads a byte', async () => {
    const { files } = await import('@/lib/files/client')
    uploadSize = Number.MAX_SAFE_INTEGER

    const outcome = await runBimExtraction(baseInput())

    expect(outcome.status).toBe('failed')
    expect(failed[0].reason).toContain('extraction limit')
    expect(files.bytes).not.toHaveBeenCalled()
  })

  it('fails the model whose upload the service no longer holds', async () => {
    upload = null

    const outcome = await runBimExtraction(baseInput())

    expect(outcome.status).toBe('failed')
    expect(stored).toHaveLength(0)
  })

  it('keeps the extraction when the declaration fails', async () => {
    declareDocuments.mockRejectedValue(new Error('the file service is down'))

    const outcome = await runBimExtraction(baseInput())

    expect(outcome.status).toBe('ready')
    expect(completed).toHaveLength(1)
    expect(failed).toHaveLength(0)
    expect(forgotten).toEqual([])
  })

  it('finishes as the run that started, and takes its files back once a newer run has the row', async () => {
    rowStillHeld = false

    const outcome = await runBimExtraction(baseInput())

    expect(completed[0].run).toMatchObject({ modelId: 'model-1', runId: 'run-1' })
    expect(outcome).toEqual({ modelId: 'model-1', status: 'superseded', elementCount: 0 })
    expect(forgotten.sort()).toEqual(stored.map((file) => file.id).sort())
    expect(declareDocuments).not.toHaveBeenCalled()
    expect(failed).toHaveLength(0)
  })

  it('takes back the index when the digest could not be stored, and fails the model', async () => {
    refuseType = 'text/markdown'

    const outcome = await runBimExtraction(baseInput())

    expect(outcome.status).toBe('failed')
    expect(completed).toHaveLength(0)
    expect(forgotten).toEqual([ofType('application/json')?.id])
  })

  it('does not report a failure for a model a newer run has taken', async () => {
    upload = text('this is not an IFC file')
    rowStillHeld = false

    const outcome = await runBimExtraction(baseInput())

    expect(failed).toHaveLength(1)
    expect(outcome.status).toBe('superseded')
    expect(outcome.error).toBeUndefined()
  })
})

describe('the stored source of a model', () => {
  it('is stored gzipped and smaller than the model it holds', async () => {
    await runBimExtraction(baseInput())

    const source = ofType(MODEL_SOURCE_TYPE)
    expect(new TextDecoder().decode(gunzipSync(source?.bytes as Uint8Array))).toBe(VALID_IFC)
    expect(source?.bytes.byteLength).toBeLessThan(text(VALID_IFC).byteLength)
  })

  it('does not fail the extraction when it could not be stored, and the model names no source', async () => {
    refuseType = MODEL_SOURCE_TYPE

    const outcome = await runBimExtraction(baseInput())

    expect(outcome.status).toBe('ready')
    expect(completed[0].files.sourceFileId).toBeNull()
    expect(completed[0].files.digestFileId).toBe(ofType('text/markdown')?.id)
  })

  it('holds the MODEL for a `.ifczip`, not the container', async () => {
    upload = createZip([{ path: 'haus-a.ifc', content: VALID_IFC }])

    const outcome = await runBimExtraction({ ...baseInput(), filename: 'haus-a.ifczip' })

    expect(outcome.status).toBe('ready')
    expect(new TextDecoder().decode(gunzipSync(ofType(MODEL_SOURCE_TYPE)?.bytes as Uint8Array))).toBe(VALID_IFC)
  })

  it('reports an archive refusal in its own words, not as "not a valid IFC file"', async () => {
    upload = createZip([
      { path: 'haus-a.ifc', content: VALID_IFC },
      { path: 'haus-b.ifc', content: VALID_IFC },
    ])

    const outcome = await runBimExtraction({ ...baseInput(), filename: 'beide.ifczip' })

    expect(outcome.status).toBe('failed')
    expect(failed[0].reason).toContain('IFC-Archiv')
    expect(failed[0].reason).toContain('exactly one')
    expect(completed).toHaveLength(0)
  })

  it('is read back unpacked from the stored copy', async () => {
    stored.push({ id: 'source-1', home: HOME, contentType: MODEL_SOURCE_TYPE, bytes: gzipSync(text(VALID_IFC)) })
    upload = null

    const source = await readModelSource({ organizationId: 'org_1', sourceFileId: 'source-1', fileId: UPLOAD })

    expect(new TextDecoder().decode(source)).toBe(VALID_IFC)
  })

  it('is read from the upload, unwrapped again, when the model names no stored copy or the copy is gone', async () => {
    upload = createZip([{ path: 'haus-a.ifc', content: VALID_IFC }])

    const none = await readModelSource({ organizationId: 'org_1', sourceFileId: null, fileId: UPLOAD })
    const gone = await readModelSource({ organizationId: 'org_1', sourceFileId: 'gone', fileId: UPLOAD })

    expect(new TextDecoder().decode(none)).toBe(VALID_IFC)
    expect(new TextDecoder().decode(gone)).toBe(VALID_IFC)
  })
})
