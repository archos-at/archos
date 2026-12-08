/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', async (original) => ({
  ...(await original<typeof import('@/lib/files/client')>()),
  files: { upload: vi.fn(), bytes: vi.fn(), forgetFile: vi.fn() },
}))

import { FilesRefusal, files } from '@/lib/files/client'
import { eraseStagedObjects, putRawMessage, putStagedObject, readStagedObject, readStagedObjectIfHeld } from './staging'

const ORGANIZATION = 'org_one'
const PROJECT = '0e5b4f2e-1d7c-4c3a-9a51-2f0d8c6b7a10'
const FILE = '5f0c1d2e-0000-4000-8000-0000000000f1'
const STAGED = { organizationId: ORGANIZATION, projectId: PROJECT, fileId: FILE }
const bytes = new Uint8Array([1, 2, 3])

const refused = (error: 'no_such_file' | 'unavailable') =>
  new FilesRefusal('bytes', error === 'no_such_file' ? 404 : 503, { error, message: error })

beforeEach(() => {
  vi.mocked(files.upload).mockReset()
  vi.mocked(files.bytes).mockReset()
  vi.mocked(files.forgetFile).mockReset()
})

describe('what a held mail keeps in the file service', () => {
  it('streams the raw message into its project’s home under the id the reception chose, as a mail of its length', async () => {
    const body = new Response(bytes).body as ReadableStream<Uint8Array>

    await putRawMessage(STAGED, body, 3)

    expect(files.upload).toHaveBeenCalledWith(ORGANIZATION, FILE, { home: `project.${PROJECT}`, contentType: 'message/rfc822', body, length: 3 })
  })

  it('stores a staged part in the same home with the type it was given', async () => {
    await putStagedObject(STAGED, bytes, 'application/pdf')

    expect(files.upload).toHaveBeenCalledWith(ORGANIZATION, FILE, { home: `project.${PROJECT}`, contentType: 'application/pdf', body: bytes, length: 3 })
  })

  it('reads a staged file back, and tells a file that is gone from a service that is down', async () => {
    vi.mocked(files.bytes).mockResolvedValueOnce(new Response(bytes))
    expect(await readStagedObject(ORGANIZATION, FILE)).toEqual(bytes)
    expect(files.bytes).toHaveBeenCalledWith(ORGANIZATION, FILE)

    vi.mocked(files.bytes).mockRejectedValueOnce(refused('no_such_file'))
    expect(await readStagedObjectIfHeld(ORGANIZATION, FILE)).toBeNull()

    vi.mocked(files.bytes).mockRejectedValueOnce(refused('no_such_file'))
    await expect(readStagedObject(ORGANIZATION, FILE)).rejects.toThrow(/no longer held/)

    vi.mocked(files.bytes).mockRejectedValueOnce(refused('unavailable'))
    await expect(readStagedObjectIfHeld(ORGANIZATION, FILE)).rejects.toBeInstanceOf(FilesRefusal)
  })

  it('erases by file id and answers the ids the service did not confirm', async () => {
    vi.mocked(files.forgetFile).mockImplementation(async (_organization, id) => {
      if (id === 'kept') throw refused('unavailable')
    })

    expect(await eraseStagedObjects(ORGANIZATION, [FILE, 'kept'])).toEqual(['kept'])
    expect(files.forgetFile).toHaveBeenCalledWith(ORGANIZATION, FILE)
  })
})
