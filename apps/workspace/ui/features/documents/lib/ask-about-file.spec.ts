/**
 * @vitest-environment node
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'

const startNewSessionDraft = vi.fn()
const setComposerPrefill = vi.fn()
const peek = vi.fn()
const open = vi.fn()
const beginHandoff = vi.fn()

vi.mock('@/features/chat/store', () => ({
  useChatStore: {
    getState: () => ({
      currentUserId: 'user-1',
      currentConversation: null,
      startNewSessionDraft,
      setComposerPrefill,
    }),
  },
}))

vi.mock('../stores/file-preview-store', () => ({
  useFilePreviewStore: {
    getState: () => ({
      file: null,
      peek,
      open,
      beginHandoff,
    }),
  },
}))

import { askAboutFile } from './ask-about-file'

describe('askAboutFile', () => {
  beforeEach(() => {
    startNewSessionDraft.mockClear()
    setComposerPrefill.mockClear()
    peek.mockClear()
    open.mockClear()
    beginHandoff.mockClear()
  })

  it('holds the viewer open until the conversation it is navigating to exists', () => {
    askAboutFile({
      projectId: 'proj-1',
      file: {
        id: 'doc-9',
        filename: 'Brandschutz.pdf',
        displayName: null,
        fileSize: 1,
        contentType: 'application/pdf',
        status: 'completed',
        folderId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        errorMessage: null,
        summary: null,
        pageCount: null,
        chunkCount: null,
        contentTypes: null,
        tags: null,
        topics: null,
        capture: null,
      },
      navigate: vi.fn(),
    })

    expect(beginHandoff).toHaveBeenCalledTimes(1)
  })

  it('lands on a new chat that names the file, with project shelf', () => {
    const navigate = vi.fn()
    askAboutFile({
      projectId: 'proj-1',
      file: {
        id: 'doc-9',
        filename: 'Brandschutz.pdf',
        displayName: 'Brandschutzkonzept',
        fileSize: 1,
        contentType: 'application/pdf',
        status: 'completed',
        folderId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        errorMessage: null,
        summary: null,
        pageCount: 1,
        chunkCount: 1,
        contentTypes: null,
        tags: null,
        topics: null,
        capture: null,
      },
      navigate,
    })

    expect(open).toHaveBeenCalled()
    expect(startNewSessionDraft).toHaveBeenCalled()
    expect(setComposerPrefill).toHaveBeenCalledWith(
      '',
      undefined,
      expect.objectContaining({
        resourceId: 'doc-9',
        filename: 'Brandschutz.pdf',
        title: 'Brandschutzkonzept',
        shelf: 'project',
      }),
    )
    expect(navigate).toHaveBeenCalledWith(
      '/app/projects/proj-1/chat?new=1&doc=doc-9&file=Brandschutz.pdf',
    )
  })

  const FILE = {
    id: 'doc-7',
    filename: 'Hausordnung.pdf',
    displayName: null,
    fileSize: 1,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    errorMessage: null,
    summary: null,
    pageCount: 1,
    chunkCount: 1,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
  }

  it.each([
    ['the Bürobibliothek', 'office_shelf', { scope: 'officeShelf', shelf: 'office_shelf' }],
    ['Meine Ablage', 'personal', { scope: 'personal', shelf: null }],
  ] as const)('a file in %s lands on a new personal chat that names it on its shelf', (_place, shelf, context) => {
    const navigate = vi.fn()
    askAboutFile({ projectId: null, shelf, file: FILE, navigate })

    expect(open).toHaveBeenCalledWith(FILE, 'peek', expect.objectContaining({ ...context, projectId: undefined }))
    expect(startNewSessionDraft).toHaveBeenCalled()
    expect(setComposerPrefill).toHaveBeenCalledWith('', undefined, expect.objectContaining({ resourceId: 'doc-7', filename: 'Hausordnung.pdf', shelf }))
    expect(navigate).toHaveBeenCalledWith(`/app/personal/chat?new=1&doc=doc-7&file=Hausordnung.pdf&shelf=${shelf}`)
  })
})
