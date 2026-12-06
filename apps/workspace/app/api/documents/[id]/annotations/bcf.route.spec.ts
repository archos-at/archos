/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/require-auth', () => ({
  requireAuthorizedSession: vi.fn().mockResolvedValue({
    userId: 'user_me',
    organizationId: 'org_1',
    email: 'miriam@buero.at',
    name: 'Miriam Hofer',
    role: 'member',
    permissions: [],
  }),
}))
vi.mock('@/lib/annotations/bcf-import', () => ({
  MAX_BCF_UPLOAD_BYTES: 8,
  importAnnotationsBcf: vi.fn(async () => ({ importId: 'import-1', version: '2.1', otherModel: false, topics: [], counts: {} })),
}))
vi.mock('@/lib/annotations/bcf-export', () => ({ bcfExportQuerySchema: { parse: vi.fn() }, exportAnnotationsBcf: vi.fn() }))

const { importAnnotationsBcf } = await import('@/lib/annotations/bcf-import')
const { POST } = await import('./bcf/route')
const { callOperation } = await import('@/lib/agent-api/dispatch')
const { findOperation } = await import('@/lib/agent-api/catalog')

const MODEL_ID = 'cca168eb-7880-46bc-98c6-b06653aeeb6c'
const actingSession = {
  userId: 'user_me',
  email: 'miriam@buero.at',
  name: 'Miriam Hofer',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member' as const,
  permissions: [],
  featureFlags: null,
}

const importOperation = () => {
  const op = findOperation('model-marks-bcf-import')
  if (!op) throw new Error('model-marks-bcf-import is not in the catalog')
  return op
}

const post = (form: FormData) =>
  POST(new Request('http://localhost/api/documents/model-doc/annotations/bcf', { method: 'POST', body: form }), {
    params: Promise.resolve({ id: 'model-doc' }),
  })

const formWith = (entries: Record<string, string | File>) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(entries)) form.append(key, value)
  return form
}

beforeEach(() => vi.mocked(importAnnotationsBcf).mockClear())

describe('POST /api/documents/[id]/annotations/bcf', () => {
  it('imports an uploaded file by its bytes', async () => {
    const response = await post(formWith({ file: new File([new Uint8Array([80, 75])], 'clash.bcfzip') }))
    expect(response.status).toBe(200)
    expect(importAnnotationsBcf).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_me' }),
      'model-doc',
      { name: 'clash.bcfzip', bytes: new Uint8Array([80, 75]) },
      expect.any(Request)
    )
  })

  it('imports a BCF document of the project named by sourceDocumentId, through the same importer', async () => {
    const response = await post(formWith({ sourceDocumentId: ' bcf-doc ' }))
    expect(response.status).toBe(200)
    expect(importAnnotationsBcf).toHaveBeenCalledWith(expect.anything(), 'model-doc', { sourceDocumentId: 'bcf-doc' }, expect.any(Request))
  })

  it.each([
    ['neither a file nor a document', {}],
    ['both a file and a document', { file: new File([new Uint8Array([1])], 'a.bcfzip'), sourceDocumentId: 'bcf-doc' }],
    ['an empty document id', { sourceDocumentId: '  ' }],
  ])('refuses %s with 400, importing nothing', async (_label, entries) => {
    const response = await post(formWith(entries))
    expect(response.status).toBe(400)
    expect(importAnnotationsBcf).not.toHaveBeenCalled()
  })

  it('refuses an upload over the size cap with 413', async () => {
    const response = await post(formWith({ file: new File([new Uint8Array(9)], 'big.bcfzip') }))
    expect(response.status).toBe(413)
    expect(importAnnotationsBcf).not.toHaveBeenCalled()
  })

  it('refuses a request with no body at all with 400, never as too large', async () => {
    const response = await POST(new Request('http://localhost/api/documents/model-doc/annotations/bcf', { method: 'POST' }), {
      params: Promise.resolve({ id: 'model-doc' }),
    })
    expect(response.status).toBe(400)
    expect(importAnnotationsBcf).not.toHaveBeenCalled()
  })
})

describe('model-marks-bcf-import, called as an operation', () => {
  const NO_SOURCE = /Send either a `file`.* or a `sourceDocumentId`/

  it.each([
    ['no body at all', { params: { id: MODEL_ID } }],
    ['an empty body', { params: { id: MODEL_ID }, body: {} }],
  ])('answers %s with 400 and what to send', async (_label, input) => {
    const result = await callOperation(importOperation(), input, actingSession)
    expect(result.status).toBe(400)
    expect(result.body).toMatchObject({ code: 'BAD_REQUEST', error: expect.stringMatching(NO_SOURCE) })
    expect(importAnnotationsBcf).not.toHaveBeenCalled()
  })

  it('still answers a file over the size cap with 413', async () => {
    const result = await callOperation(
      importOperation(),
      { params: { id: MODEL_ID }, body: { files: [{ name: 'big.bcfzip', contentBase64: Buffer.from(new Uint8Array(9)).toString('base64') }] } },
      actingSession,
    )
    expect(result.status).toBe(413)
    expect(importAnnotationsBcf).not.toHaveBeenCalled()
  })
})
