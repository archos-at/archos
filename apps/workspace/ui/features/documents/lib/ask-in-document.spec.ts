/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { askFrameOn, dropAskFrame } from '@/features/chat/ask-frame'

const preview = vi.hoisted(() => ({
  file: null as { id: string } | null,
  peek: vi.fn(),
  open: vi.fn(),
  beginHandoff: vi.fn(),
}))

vi.mock('../stores/file-preview-store', () => ({
  useFilePreviewStore: { getState: () => preview },
}))

import { askInDocumentConversation } from './ask-in-document'

const file = {
  id: 'doc-9',
  filename: 'Grundriss_EG.pdf',
  displayName: null,
  fileSize: 1,
  contentType: 'application/pdf',
  status: 'success',
  createdAt: '2026-12-01T00:00:00.000Z',
} as Parameters<typeof askInDocumentConversation>[0]['file']

describe('askInDocumentConversation', () => {
  beforeEach(() => {
    preview.file = null
    preview.peek.mockClear()
    preview.open.mockClear()
    preview.beginHandoff.mockClear()
    dropAskFrame()
  })

  it("opens the person's conversation about the document, with the view beside it", async () => {
    const navigate = vi.fn()
    const resolveThread = vi.fn().mockResolvedValue('conv-doc-9')

    await askInDocumentConversation({ projectId: 'proj-1', file, navigate, resolveThread })

    expect(resolveThread).toHaveBeenCalledWith('doc-9', { title: 'Grundriss_EG.pdf' })
    expect(preview.open).toHaveBeenCalledWith(file, 'peek', { projectId: 'proj-1', scope: 'files' })
    expect(preview.beginHandoff).toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-doc-9')
    expect(askFrameOn('doc-9')).toBeNull()
  })

  it('keeps the frame it was asked from for the question the person types there', async () => {
    preview.file = { id: 'doc-9' }
    const region = { page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.1 }

    await askInDocumentConversation({
      projectId: 'proj-1',
      file,
      frame: { region, drawnOn: 'v3' },
      navigate: vi.fn(),
      resolveThread: vi.fn().mockResolvedValue('conv-doc-9'),
    })

    expect(preview.peek).toHaveBeenCalled()
    expect(preview.open).not.toHaveBeenCalled()
    expect(askFrameOn('doc-9')).toMatchObject({ region, drawnOn: 'v3' })
  })
})
