import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileItem } from '../file-types'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { openSubjectFile } from './open-subject-file'

const chat = vi.hoisted(() => ({ subject: null as { resourceId: string } | null }))
vi.mock('@/features/chat/store', () => ({
  useChatStore: { getState: () => ({ composerSubject: chat.subject }) },
}))

const fetchMock = vi.fn()

beforeEach(() => {
  chat.subject = { resourceId: 'doc-1' }
  useFilePreviewStore.setState({ file: null, hidden: false, mode: 'modal', context: {} })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

const subject = { resourceType: 'document', resourceId: 'doc-1', shelf: 'session' } as const

describe('„Datei anzeigen“ above the composer (openSubjectFile)', () => {
  it('opens the subject’s document when no preview holds it, the state that made the button dead', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ id: 'doc-1', filename: 'Bescheid.pdf', status: 'success', createdAt: '2026-11-30T10:00:00Z' }))
    )
    await expect(openSubjectFile(subject, null)).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc-1/status')
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
    expect(useFilePreviewStore.getState().mode).toBe('peek')
  })

  it('shows the held preview again without a request when it already holds the subject', async () => {
    useFilePreviewStore.setState({ file: { id: 'doc-1', filename: 'Bescheid.pdf' } as FileItem, mode: 'peek', hidden: true })
    await expect(openSubjectFile(subject, null)).resolves.toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(useFilePreviewStore.getState().hidden).toBe(false)
  })

  it('reports a document it cannot read, so the caller can say so', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }))
    await expect(openSubjectFile(subject, null)).resolves.toBe(false)
  })

  it('opens nothing when the subject was cleared while the file was being read', async () => {
    fetchMock.mockImplementation(async () => {
      chat.subject = null
      return new Response(JSON.stringify({ id: 'doc-1', filename: 'Bescheid.pdf', status: 'success', createdAt: '2026-11-30T10:00:00Z' }))
    })
    await openSubjectFile(subject, null)
    expect(useFilePreviewStore.getState().file).toBeNull()
  })
})
