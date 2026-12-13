/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ bytes: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))

import { FileMissingError } from '@/lib/api/errors'
import { FilesRefusal } from '@/lib/files/client'
import { storedFileOf } from './stored-copy'

const FILE_ID = '00000000-0000-4000-8000-0000000000b1'
const stored = (contentType: string | null) => ({ organizationId: 'org_1', fileId: FILE_ID, contentType })

beforeEach(() => {
  vi.clearAllMocks()
  files.bytes.mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'application/pdf' } }))
})

describe('storedFileOf', () => {
  it('reads the bytes of the file the document names from the file service, under the name asked for', async () => {
    const file = await storedFileOf(stored('image/png'), 'Plan (Kopie).png')

    expect(files.bytes).toHaveBeenCalledWith('org_1', FILE_ID)
    expect(file.name).toBe('Plan (Kopie).png')
    expect(file.type).toBe('image/png')
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('takes the type the service answers for a document that records none', async () => {
    expect((await storedFileOf(stored(null), 'plan.pdf')).type).toBe('application/pdf')
  })

  it('reports a file the service does not hold as missing', async () => {
    files.bytes.mockRejectedValue(new FilesRefusal('bytes', 404, { error: 'no_such_file', message: 'no such file' }))

    await expect(storedFileOf(stored('application/pdf'), 'plan.pdf')).rejects.toBeInstanceOf(FileMissingError)
  })

  it('reports a document that names no file as missing, without asking the service', async () => {
    await expect(storedFileOf({ ...stored('application/pdf'), fileId: null }, 'plan.pdf')).rejects.toBeInstanceOf(FileMissingError)
    expect(files.bytes).not.toHaveBeenCalled()
  })

  it('lets a refusal that is no missing file through as it is', async () => {
    const refused = new FilesRefusal('bytes', 400, { error: 'bad_request', message: 'no such range' })
    files.bytes.mockRejectedValue(refused)

    await expect(storedFileOf(stored('application/pdf'), 'plan.pdf')).rejects.toBe(refused)
  })
})
