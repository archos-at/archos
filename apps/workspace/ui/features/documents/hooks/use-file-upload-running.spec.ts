import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))
vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))
vi.mock('../orchestrator', () => ({
  UploadOrchestrator: { watchDocuments: vi.fn(), pollSessionDocuments: vi.fn() },
}))
vi.mock('./use-upload-orchestrator', () => ({ useUploadOrchestrator: vi.fn() }))
vi.mock('@/adapters/api/upload-screening-policy', async (importOriginal) => {
  const { SUGGESTED_SCREENING_POLICY } = await import('@/lib/upload-screening/policy')
  return {
    ...(await importOriginal<typeof import('@/adapters/api/upload-screening-policy')>()),
    loadUploadScreeningPolicy: vi.fn().mockResolvedValue(SUGGESTED_SCREENING_POLICY),
  }
})

import { installFakeXhr, type FakeXhrHandle } from '@/test-utils/xhr-mock'
import { UPLOAD_CONCURRENCY } from '../lib/upload-queue'
import { useDocumentsStore } from '../store'
import { CHAT, makeFile, makeFiles, renderUpload, uploadOk } from './use-file-upload.fixtures'
import { useFileUpload } from './use-file-upload'

let xhr: FakeXhrHandle
let running: Promise<unknown>[] = []

const rows = () => useDocumentsStore.getState().trackedFiles
const isUploading = () => useDocumentsStore.getState().isUploading
const asksBeforeLeaving = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
const renderChat = () => renderHook(() => useFileUpload({ collectionName: CHAT }))

async function start({ current }: { current: ReturnType<typeof useFileUpload> }, files: File[]): Promise<void> {
  const requests = xhr.requests.length + Math.min(files.length, UPLOAD_CONCURRENCY)
  await act(async () => {
    running.push(current.uploadFiles(files))
    await vi.waitFor(() => expect(xhr.requests).toHaveLength(requests))
  })
}

beforeEach(() => {
  running = []
  xhr = installFakeXhr()
  useDocumentsStore.setState({ trackedFiles: [], recentlyDeletedIds: new Set(), isUploading: false, error: null })
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
})

afterEach(async () => {
  await act(async () => {
    let ended = false
    const end = Promise.all(running).then(() => (ended = true))
    while (!ended) {
      for (const request of xhr.requests) if (!request.aborted) request.abort()
      await Promise.race([end, new Promise((resolve) => setTimeout(resolve, 1))])
    }
  })
  expect(isUploading()).toBe(false)
  expect(asksBeforeLeaving()).toBe(false)
  xhr.restore()
  vi.unstubAllGlobals()
})

describe('useFileUpload — uploads that outlive the list that started them', () => {
  it('stops one file of an upload that began before the list was closed and opened again', async () => {
    const before = renderUpload()
    await start(before.result, makeFiles(UPLOAD_CONCURRENCY + 1))
    before.unmount()

    const { result } = renderUpload()
    act(() => result.current.cancelFile(rows()[0]!.id))
    expect(xhr.requests[0]!.aborted).toBe(true)
    expect(xhr.requests[1]!.aborted).toBe(false)
    expect(rows()[0]!.status).toBe('canceled')
  })

  it('stops all of them, the ones still waiting included, and leaves an attachment of the chat alone', async () => {
    const before = renderUpload()
    await start(before.result, makeFiles(UPLOAD_CONCURRENCY + 2))
    before.unmount()
    await start(renderChat().result, [makeFile()])

    const { result } = renderUpload()
    await act(async () => {
      result.current.cancelUpload()
      await running[0]
    })
    expect(xhr.requests.map((request) => request.aborted)).toEqual([...Array.from({ length: UPLOAD_CONCURRENCY }, () => true), false])
    expect(rows().filter((row) => row.collectionName !== CHAT).map((row) => row.status)).toEqual(
      Array.from({ length: UPLOAD_CONCURRENCY + 2 }, () => 'canceled')
    )
    expect(isUploading()).toBe(true)
  })

  it('keeps asking before the tab closes while a file is on its way, whatever is shown', async () => {
    const list = renderUpload()
    expect(asksBeforeLeaving()).toBe(false)
    await start(list.result, makeFiles(1))
    expect(asksBeforeLeaving()).toBe(true)
    list.unmount()
    expect(asksBeforeLeaving()).toBe(true)
  })

  it('counts as uploading until the last upload ends, not the first', async () => {
    const { result } = renderUpload()
    await start(result, makeFiles(2))
    await start(result, [makeFile()])

    await act(async () => {
      xhr.last().respond(200, uploadOk('doc-1'))
      await running[1]
    })
    expect(isUploading()).toBe(true)
    expect(asksBeforeLeaving()).toBe(true)
  })
})

describe('useFileUpload — an attachment removed while it is on its way', () => {
  it('stops the transfer, so the conversation never holds the file', async () => {
    const { result } = renderChat()
    await start(result, [makeFile()])

    await act(async () => {
      await result.current.deleteFile(rows()[0]!.id)
      await running[0]
    })
    expect(xhr.last().aborted).toBe(true)
    expect(rows()).toEqual([])
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/session/documents/'), expect.anything())
  })

  async function removeOnceSent(answer: object): Promise<void> {
    const { result } = renderChat()
    await start(result, [makeFile()])
    await act(async () => {
      xhr.last().emitProgress(10, 10)
      await result.current.deleteFile(rows()[0]!.id)
      xhr.last().respond(200, JSON.stringify(answer))
      await running[0]
    })
    expect(xhr.last().aborted).toBe(false)
  }

  it('deletes the document of a file the server already had in full', async () => {
    await removeOnceSent({ documentId: 'doc-1', status: 'pending' })
    expect(fetch).toHaveBeenCalledWith('/api/session/documents/doc-1', { method: 'DELETE' })
    expect(rows()).toEqual([])
  })

  it('says nothing about a file the server refused after it was removed', async () => {
    const { result } = renderChat()
    await start(result, [makeFile()])
    await act(async () => {
      xhr.last().emitProgress(10, 10)
      await result.current.deleteFile(rows()[0]!.id)
      xhr.last().respond(500)
      await running[0]
    })
    expect(useDocumentsStore.getState().error).toBeNull()
  })

  it.each([
    ['the same bytes', { status: 'completed', unchanged: true }],
    ['a new version under its name', { status: 'pending', replaced: true }],
  ])('leaves the document alone that the conversation held before: %s', async (_sent, answer) => {
    await removeOnceSent({ documentId: 'doc-1', ...answer })
    expect(fetch).not.toHaveBeenCalledWith('/api/session/documents/doc-1', expect.anything())
    expect(rows()).toEqual([])
  })

  it('shows the file again when it could not be deleted', async () => {
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input).endsWith('/doc-1') ? Response.json({ error: { message: 'Legal hold' } }, { status: 409 }) : Response.json({})
    )
    await removeOnceSent({ documentId: 'doc-1', status: 'pending' })
    expect(rows()).toMatchObject([{ serverFileId: 'doc-1', status: 'ingesting' }])
    expect(useDocumentsStore.getState().error).toBe('Legal hold')
  })
})
