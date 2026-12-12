import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { FileItem } from '../components/project-file-workspace'
import { useFilePreviewStore } from '../stores/file-preview-store'
import { dropFileSubject, openFilePeek, resetFilePeekBinding } from './open-file-peek'

const toasted = vi.hoisted(() => ({ calls: [] as { message: string; undo?: () => void }[] }))
vi.mock('sonner', () => ({
  toast: (message: string, options?: { action?: { onClick: () => void } }) => {
    toasted.calls.push({ message, undo: options?.action?.onClick })
  },
}))

const FILE: FileItem = {
  id: 'doc-1',
  filename: 'plan.pdf',
  displayName: null,
  fileSize: 12,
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
}

describe('openFilePeek', () => {
  beforeEach(() => {
    resetFilePeekBinding()
    useFilePreviewStore.setState({
      file: null,
      mode: 'modal',
      hidden: false,
      keepsSubject: false,
      peekWidth: 320,
      context: {},
    })
    useChatStore.setState({ composerSubject: null })
  })

  afterEach(() => {
    resetFilePeekBinding()
    useFilePreviewStore.setState({ file: null, hidden: false, mode: 'modal', keepsSubject: false, context: {} })
    useChatStore.setState({ composerSubject: null })
  })

  it('gives the preview the file’s own shelf, so a question on a region of it names where it lies', () => {
    const shelves = (['session', 'office', 'project'] as const).map((source) => {
      openFilePeek({ file: FILE, source, projectId: 'p1' })
      return useFilePreviewStore.getState().context.shelf
    })
    expect(shelves).toEqual(['session', 'office_shelf', 'project'])
  })

  it('opens the peek and binds composerSubject to the filename', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    const preview = useFilePreviewStore.getState()
    expect(preview.file?.id).toBe('doc-1')
    expect(preview.mode).toBe('peek')
    expect(preview.hidden).toBe(false)
    expect(useChatStore.getState().composerSubject).toEqual({
      resourceType: 'document',
      resourceId: 'doc-1',
      title: 'plan.pdf',
      filename: 'plan.pdf',
      shelf: 'project',
    })
  })

  it('keeps a bound subject when the peek is hidden so the composer bar stays', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    useFilePreviewStore.getState().hide()
    expect(useFilePreviewStore.getState().hidden).toBe(true)
    expect(useChatStore.getState().composerSubject?.resourceId).toBe('doc-1')
  })

  it('clears a bound subject when the peek is closed', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    useFilePreviewStore.getState().close()
    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(useChatStore.getState().composerSubject).toBeNull()
  })

  it('keeps a bound subject when the file the chat parked is shown in the Ablage and closed there', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    useFilePreviewStore.getState().hide()

    useFilePreviewStore.getState().reveal(FILE, { projectId: 'p1' })
    useFilePreviewStore.getState().close()

    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(useChatStore.getState().composerSubject?.resourceId).toBe('doc-1')
  })

  it('keeps a subject the Ablage kept when an unrelated file is closed later', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    useFilePreviewStore.getState().hide()
    useFilePreviewStore.getState().reveal(FILE, { projectId: 'p1' })
    useFilePreviewStore.getState().close()

    useFilePreviewStore.getState().open({ ...FILE, id: 'doc-2' }, 'peek')
    useFilePreviewStore.getState().close()

    expect(useChatStore.getState().composerSubject?.resourceId).toBe('doc-1')
  })

  it('drops a bound subject when the file shown in the Ablage is deleted', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    useFilePreviewStore.getState().hide()
    useFilePreviewStore.getState().reveal(FILE, { projectId: 'p1' })

    useFilePreviewStore.getState().drop('doc-1')

    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(useChatStore.getState().composerSubject).toBeNull()
  })

  it('does not steal an Ask-Agent subject that was not bound by this helper', () => {
    useChatStore.getState().setComposerSubject({
      resourceType: 'document',
      resourceId: 'other',
      filename: 'other.pdf',
    })
    useFilePreviewStore.getState().open(FILE, 'peek')
    useFilePreviewStore.getState().hide()
    expect(useChatStore.getState().composerSubject?.resourceId).toBe('other')
  })
})

describe('dropFileSubject — the one control here that ends things', () => {
  beforeEach(() => {
    toasted.calls = []
    resetFilePeekBinding()
    useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, peekWidth: 320, context: {} })
    useChatStore.setState({ composerSubject: null })
  })

  it('closes the viewer and drops the subject', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })

    dropFileSubject({ cleared: 'cleared', undo: 'undo' })

    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(useChatStore.getState().composerSubject).toBeNull()
  })

  it('offers an undo that puts BOTH halves back', () => {
    openFilePeek({ file: FILE, source: 'project', projectId: 'p1' })
    const subjectBefore = useChatStore.getState().composerSubject

    dropFileSubject({ cleared: 'cleared', undo: 'undo' })
    expect(toasted.calls).toHaveLength(1)
    toasted.calls[0].undo?.()

    const preview = useFilePreviewStore.getState()
    expect(preview.file?.id).toBe('doc-1')
    expect(preview.mode).toBe('peek')
    expect(preview.context.projectId).toBe('p1')
    expect(useChatStore.getState().composerSubject).toEqual(subjectBefore)
  })
})
