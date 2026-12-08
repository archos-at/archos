/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/client', () => ({ files: { forgetDocument: vi.fn(), forgetFile: vi.fn() } }))
vi.mock('./forget-repository', () => ({ listFileIdsOnlyOf: vi.fn() }))
vi.mock('@/lib/files/kept-with-document', () => ({ blobsKeptWithDocument: vi.fn() }))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))

import { UpstreamError } from '@/lib/api/errors'
import { files } from '@/lib/files/client'
import { blobsKeptWithDocument } from '@/lib/files/kept-with-document'
import { listFileIdsOnlyOf } from './forget-repository'
import { forgetDocumentOrKeepRow, forgetLearnedFacts } from './forget'

const steps: string[] = []

beforeEach(() => {
  vi.clearAllMocks()
  steps.length = 0
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(listFileIdsOnlyOf).mockImplementation(async () => {
    steps.push('list')
    return ['file-1', 'file-2']
  })
  vi.mocked(blobsKeptWithDocument).mockResolvedValue([])
  vi.mocked(files.forgetDocument).mockImplementation(async (_org, id) => {
    steps.push(`document ${id}`)
  })
  vi.mocked(files.forgetFile).mockImplementation(async (_org, id) => {
    steps.push(`file ${id}`)
  })
})

describe('forgetDocumentOrKeepRow', () => {
  it('forgets the document in the file service, then every file only it names', async () => {
    await forgetDocumentOrKeepRow('doc-1', 'org-1')

    expect(listFileIdsOnlyOf).toHaveBeenCalledWith('doc-1', 'org-1')
    expect(files.forgetDocument).toHaveBeenCalledWith('org-1', 'doc-1')
    expect(steps).toEqual(['list', 'document doc-1', 'file file-1', 'file file-2'])
  })

  it('forgets the pictures kept with the document too: annotation photos, their thumbnails, view pictures and what a model was read into', async () => {
    vi.mocked(blobsKeptWithDocument).mockImplementation(async () => {
      steps.push('blobs')
      return ['photo-1', 'thumbnail-1', 'view-1', 'file-2']
    })

    await forgetDocumentOrKeepRow('doc-1', 'org-1')

    expect(blobsKeptWithDocument).toHaveBeenCalledWith('org-1', 'doc-1')
    expect(steps).toEqual([
      'list',
      'blobs',
      'document doc-1',
      'file file-1',
      'file file-2',
      'file photo-1',
      'file thumbnail-1',
      'file view-1',
    ])
  })

  it('refuses, so the caller keeps the row and its pictures stay listed, when a picture is not confirmed forgotten', async () => {
    vi.mocked(blobsKeptWithDocument).mockResolvedValue(['photo-1'])
    vi.mocked(files.forgetFile).mockImplementation(async (_org, id) => {
      if (id === 'photo-1') throw new Error('files: 503')
    })

    await expect(forgetDocumentOrKeepRow('doc-1', 'org-1')).rejects.toBeInstanceOf(UpstreamError)
  })

  it('forgets the document even when another row still names each of its files', async () => {
    vi.mocked(listFileIdsOnlyOf).mockResolvedValue([])

    await forgetDocumentOrKeepRow('doc-1', 'org-1')

    expect(files.forgetDocument).toHaveBeenCalledWith('org-1', 'doc-1')
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('refuses, so the caller keeps the row, when the service does not confirm the document', async () => {
    vi.mocked(files.forgetDocument).mockRejectedValue(new Error('files: 503'))

    await expect(forgetDocumentOrKeepRow('doc-1', 'org-1')).rejects.toBeInstanceOf(UpstreamError)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('refuses when the service does not confirm one of the files', async () => {
    vi.mocked(files.forgetFile).mockImplementation(async (_org, id) => {
      if (id === 'file-2') throw new Error('files: 503')
    })

    await expect(forgetDocumentOrKeepRow('doc-1', 'org-1')).rejects.toBeInstanceOf(UpstreamError)
    expect(files.forgetFile).toHaveBeenCalledTimes(2)
  })
})

describe('forgetLearnedFacts', () => {
  const doc = { id: 'doc-1', collectionName: 'proj_abc', filename: 'plan.pdf' }
  const backend = vi.fn()

  beforeEach(() => {
    backend.mockReset()
    vi.stubGlobal('fetch', backend)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('asks the agent backend to drop what it learned from the document, for good', async () => {
    backend.mockResolvedValue({ ok: true })

    expect(await forgetLearnedFacts(doc)).toBe(true)

    const [url, init] = backend.mock.calls[0]
    expect(url).toBe('http://backend:8000/v1/collections/proj_abc/documents')
    expect(init.method).toBe('DELETE')
    expect(JSON.parse(init.body)).toEqual({
      file_ids: ['plan.pdf'],
      documents: [{ id: 'doc-1', file_name: 'plan.pdf' }],
      permanent: true,
    })
  })

  it('says the facts were kept when the backend refuses or cannot be reached, and never throws', async () => {
    backend.mockResolvedValueOnce({ ok: false, status: 503 })
    expect(await forgetLearnedFacts(doc)).toBe(false)

    backend.mockRejectedValueOnce(new Error('backend down'))
    expect(await forgetLearnedFacts(doc)).toBe(false)
  })
})
