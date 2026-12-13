/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://aiq-api' }))

import { INTERNAL_TOKEN_HEADER } from '@/lib/internal-auth'
import {
  ArchiveMissingError,
  AttachmentTooLargeError,
  readArchiveAttachment,
  readArchivePage,
  UnreadableArchiveError,
  type ArchiveRef,
} from './archive-client'

const ARCHIVE: ArchiveRef = { organizationId: 'org_one', parts: ['part-1', 'part-2'], partSize: 32, size: 40 }
const ON_WIRE = { organization_id: 'org_one', parts: ['part-1', 'part-2'], part_size: 32, size: 40 }
const fetchMock = vi.fn()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('INTERNAL_API_TOKEN', 'internal-token')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  fetchMock.mockReset()
})

describe('the archive reader', () => {
  it('is given the archive as its part files in order and their size, never a URL or a key', async () => {
    fetchMock.mockResolvedValue(Response.json({ total: 0, next_position: null, messages: [] }))

    expect(await readArchivePage(ARCHIVE, 20, 10)).toEqual({ total: 0, next_position: null, messages: [] })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://aiq-api/v1/mail-archive/messages')
    expect(JSON.parse(init.body)).toEqual({ archive: ON_WIRE, start: 20, limit: 10 })
    expect(init.headers[INTERNAL_TOKEN_HEADER]).toBe('internal-token')
  })

  it('asks for one attachment by position and index over the same parts', async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1, 2, 3])))

    expect(await readArchiveAttachment(ARCHIVE, 7, 2)).toEqual(new Uint8Array([1, 2, 3]))

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://aiq-api/v1/mail-archive/attachment')
    expect(JSON.parse(init.body)).toEqual({ archive: ON_WIRE, position: 7, index: 2 })
  })

  it('tells an archive nobody can read from an attachment that is too large', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ detail: 'not a PST' }, { status: 422 }))
    await expect(readArchivePage(ARCHIVE, 0, 10)).rejects.toBeInstanceOf(UnreadableArchiveError)

    fetchMock.mockResolvedValueOnce(new Response('', { status: 413 }))
    await expect(readArchiveAttachment(ARCHIVE, 0, 0)).rejects.toBeInstanceOf(AttachmentTooLargeError)
  })

  it('tells an archive whose part the file service no longer holds from one it could not reach', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ detail: 'A part of the archive is missing from storage.' }, { status: 410 }))
    await expect(readArchivePage(ARCHIVE, 0, 10)).rejects.toBeInstanceOf(ArchiveMissingError)

    fetchMock.mockResolvedValueOnce(Response.json({ detail: 'The archive could not be read from storage.' }, { status: 502 }))
    await expect(readArchiveAttachment(ARCHIVE, 0, 0)).rejects.not.toBeInstanceOf(ArchiveMissingError)
  })
})
