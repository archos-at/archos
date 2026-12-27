/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', async (original) => ({
  ...(await original<typeof import('./client')>()),
  files: { upload: vi.fn(), bytes: vi.fn(), forgetFile: vi.fn() },
}))

import { FilesRefusal, files } from './client'
import { forgetBlobs, projectHome, readBlob, storeBlob } from './blobs'

const ORGANIZATION = 'org_one'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const bytes = new Uint8Array([1, 2, 3])

const refused = (error: 'no_such_file' | 'unavailable') =>
  new FilesRefusal('bytes', error === 'no_such_file' ? 404 : 503, { error, message: error })

beforeEach(() => {
  vi.mocked(files.upload).mockReset()
  vi.mocked(files.bytes).mockReset()
  vi.mocked(files.forgetFile).mockReset()
})

describe('a blob in the file service', () => {
  it('is stored as a new file of its home, with its type and its length, and answers the id it chose', async () => {
    const id = await storeBlob(ORGANIZATION, { home: 'project.p-1', contentType: 'image/png', bytes })

    expect(id).toMatch(UUID)
    expect(files.upload).toHaveBeenCalledWith(ORGANIZATION, id, { home: 'project.p-1', contentType: 'image/png', body: bytes, length: 3 })
  })

  it('chooses a new id for every blob', async () => {
    const first = await storeBlob(ORGANIZATION, { home: 'feedback', contentType: 'image/png', bytes })
    const second = await storeBlob(ORGANIZATION, { home: 'feedback', contentType: 'image/png', bytes })

    expect(first).not.toBe(second)
  })

  it('reads back the bytes the service holds', async () => {
    vi.mocked(files.bytes).mockResolvedValue(new Response(bytes))

    expect(await readBlob(ORGANIZATION, 'file-1')).toEqual(bytes)
    expect(files.bytes).toHaveBeenCalledWith(ORGANIZATION, 'file-1')
  })

  it('answers null for a file the service no longer holds, and throws any other refusal', async () => {
    vi.mocked(files.bytes).mockRejectedValueOnce(refused('no_such_file'))
    expect(await readBlob(ORGANIZATION, 'file-1')).toBeNull()

    vi.mocked(files.bytes).mockRejectedValueOnce(refused('unavailable'))
    await expect(readBlob(ORGANIZATION, 'file-1')).rejects.toBeInstanceOf(FilesRefusal)
  })

  it('forgets every file and answers the ones the service did not confirm', async () => {
    vi.mocked(files.forgetFile).mockImplementation(async (_organization, id) => {
      if (id === 'file-2') throw refused('unavailable')
    })

    expect(await forgetBlobs(ORGANIZATION, ['file-1', 'file-2', 'file-3'])).toEqual(['file-2'])
    expect(files.forgetFile).toHaveBeenCalledTimes(3)
  })

  it('names the home of a project the way a document of that project is housed', () => {
    expect(projectHome('p-1')).toBe('project.p-1')
  })
})
