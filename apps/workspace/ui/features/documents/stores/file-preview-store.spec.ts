import { describe, expect, it, beforeEach } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import {
  FILE_PEEK_WIDTH_DEFAULT,
  FILE_PEEK_WIDTH_DRAWING,
  FILE_PEEK_WIDTH_MAX,
  FILE_PEEK_WIDTH_MIN,
  FILE_PEEK_WIDTH_STORAGE_KEY,
  isFilePeekVisible,
  readStoredPeekWidth,
  useFilePreviewStore,
} from './file-preview-store'
import type { FileItem } from '../components/project-file-workspace'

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

describe('file-preview-store', () => {
  beforeEach(() => {
    useFilePreviewStore.setState({
      file: null,
      mode: 'modal',
      hidden: false,
      keepsSubject: false,
      peekWidth: 320,
      ownPeekWidth: 320,
      context: {},
    })
    useChatStore.setState({ composerSubject: null })
    window.localStorage.clear()
  })

  it('expand and hide keep the file so coming back can restore the peek', () => {
    useFilePreviewStore.getState().open(FILE, 'peek')
    useFilePreviewStore.getState().expand()
    expect(useFilePreviewStore.getState().mode).toBe('expanded')
    useFilePreviewStore.getState().hide()
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
    expect(useFilePreviewStore.getState().hidden).toBe(true)
    useFilePreviewStore.getState().peek()
    expect(useFilePreviewStore.getState().hidden).toBe(false)
    expect(useFilePreviewStore.getState().mode).toBe('peek')
  })

  it('hide keeps an Ask subject so the pill can dismiss it; close still clears', () => {
    useFilePreviewStore.getState().open(FILE, 'peek')
    const subject = {
      resourceType: 'document' as const,
      resourceId: 'doc-1',
      filename: 'plan.pdf',
    }
    useChatStore.setState({ composerSubject: subject })
    useFilePreviewStore.getState().hide()
    expect(useChatStore.getState().composerSubject).toEqual(subject)

    useFilePreviewStore.getState().peek()
    useFilePreviewStore.getState().close()
    expect(useChatStore.getState().composerSubject).toBeNull()
    expect(useFilePreviewStore.getState().file).toBeNull()
  })

  it('keeps what the chat asks about when a file it held parked is shown in the Ablage and closed there', () => {
    const subject = { resourceType: 'document' as const, resourceId: 'doc-1', filename: 'plan.pdf' }
    useFilePreviewStore.getState().open(FILE, 'peek')
    useChatStore.setState({ composerSubject: subject })
    useFilePreviewStore.getState().hide()

    useFilePreviewStore.getState().reveal(FILE, { projectId: 'p1' })
    expect(useFilePreviewStore.getState()).toMatchObject({ mode: 'modal', hidden: false, context: { projectId: 'p1' } })
    useFilePreviewStore.getState().close()

    expect(useChatStore.getState().composerSubject).toEqual(subject)
    expect(useFilePreviewStore.getState().file).toBeNull()
  })

  it('shows a file with the context of the place that shows it, never another place’s', () => {
    useFilePreviewStore.getState().reveal(FILE, { scope: 'officeShelf', shelf: 'office_shelf', detailsLead: 'Norm' })
    useFilePreviewStore.getState().reveal({ ...FILE, id: 'doc-2' }, { scope: 'personal', shelf: null })

    expect(useFilePreviewStore.getState().context).toEqual({ scope: 'personal', shelf: null })
  })

  it('opens a file with nothing left of the place the one before was opened from', () => {
    useFilePreviewStore.getState().open(FILE, 'peek', { scope: 'officeShelf', shelf: 'office_shelf', canManage: false })
    useFilePreviewStore.getState().close()
    useFilePreviewStore.getState().open({ ...FILE, id: 'doc-2' }, 'peek', { projectId: 'p1', scope: 'files' })

    expect(useFilePreviewStore.getState().context).toEqual({ projectId: 'p1', scope: 'files' })
  })

  it('keeps the place the agent pointed at when a parked file is shown', () => {
    const target = { fileId: 'doc-1', page: 2, passage: null, regions: null, key: 'k1' }
    useFilePreviewStore.getState().open(FILE, 'peek')
    useFilePreviewStore.getState().setViewerTarget(target)
    useFilePreviewStore.getState().hide()

    useFilePreviewStore.getState().reveal(FILE, {})

    expect(useFilePreviewStore.getState().viewerTarget).toEqual(target)
  })

  it('keeps what the chat asks about when the Ablage shows it while the chat holds another file parked', () => {
    const subject = { resourceType: 'document' as const, resourceId: 'doc-2', filename: 'baubeschreibung.pdf' }
    useChatStore.setState({ composerSubject: subject })
    useFilePreviewStore.getState().open(FILE, 'peek')
    useFilePreviewStore.getState().hide()

    useFilePreviewStore.getState().reveal({ ...FILE, id: 'doc-2', filename: 'baubeschreibung.pdf' }, {})
    expect(useFilePreviewStore.getState()).toMatchObject({ file: { id: 'doc-2' }, mode: 'modal', viewerTarget: null })
    useFilePreviewStore.getState().close()

    expect(useChatStore.getState().composerSubject).toEqual(subject)
  })

  it.each([
    ['open', () => useFilePreviewStore.getState().open(FILE, 'modal')],
    ['peek', () => useFilePreviewStore.getState().peek()],
    ['expand', () => useFilePreviewStore.getState().expand()],
  ])('lets a shown file drop the chat’s subject again once %s takes it elsewhere', (_name, act) => {
    useFilePreviewStore.getState().open(FILE, 'peek')
    useFilePreviewStore.getState().hide()
    useFilePreviewStore.getState().reveal(FILE, {})

    act()

    expect(useFilePreviewStore.getState().keepsSubject).toBe(false)
  })

  describe('a deleted file leaves the chat too', () => {
    const subject = { resourceType: 'document' as const, resourceId: 'doc-1', filename: 'plan.pdf' }

    it('drops a parked file and the subject that names it', () => {
      useFilePreviewStore.getState().open(FILE, 'peek')
      useChatStore.setState({ composerSubject: subject })
      useFilePreviewStore.getState().hide()

      useFilePreviewStore.getState().drop('doc-1')

      expect(useFilePreviewStore.getState().file).toBeNull()
      expect(useChatStore.getState().composerSubject).toBeNull()
    })

    it('drops the subject of a file shown in the Ablage, though showing it kept the subject', () => {
      useFilePreviewStore.getState().open(FILE, 'peek')
      useChatStore.setState({ composerSubject: subject })
      useFilePreviewStore.getState().hide()
      useFilePreviewStore.getState().reveal(FILE, {})

      useFilePreviewStore.getState().drop('doc-1')

      expect(useFilePreviewStore.getState().file).toBeNull()
      expect(useChatStore.getState().composerSubject).toBeNull()
    })

    it('leaves a different file open', () => {
      useFilePreviewStore.getState().open(FILE, 'modal')

      useFilePreviewStore.getState().drop('doc-other')

      expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
    })
  })

  it('hide does not clear a subject that is a different file', () => {
    const other = {
      resourceType: 'document' as const,
      resourceId: 'doc-other',
      filename: 'other.pdf',
    }
    useFilePreviewStore.getState().open(FILE, 'peek')
    useChatStore.setState({ composerSubject: other })
    useFilePreviewStore.getState().hide()
    expect(useChatStore.getState().composerSubject).toEqual(other)
  })

  it('isFilePeekVisible is only true for an unhidden peek or expanded pane', () => {
    expect(isFilePeekVisible({ file: FILE, hidden: false, mode: 'peek' })).toBe(true)
    expect(isFilePeekVisible({ file: FILE, hidden: false, mode: 'expanded' })).toBe(true)
    expect(isFilePeekVisible({ file: FILE, hidden: true, mode: 'peek' })).toBe(false)
    expect(isFilePeekVisible({ file: FILE, hidden: false, mode: 'modal' })).toBe(false)
    expect(isFilePeekVisible({ file: null, hidden: false, mode: 'peek' })).toBe(false)
  })

  describe('a drawing opens the dock wide enough to measure in', () => {
    const DOCUMENT: FileItem = { ...FILE, id: 'doc-2', filename: 'Baubeschreibung.pdf' }

    it('opens a drawing beside the conversation wider than the default', () => {
      useFilePreviewStore.getState().open(FILE, 'peek')

      expect(useFilePreviewStore.getState().peekWidth).toBe(FILE_PEEK_WIDTH_DRAWING)
      expect(useFilePreviewStore.getState().ownPeekWidth).toBe(FILE_PEEK_WIDTH_DEFAULT)
      expect(window.localStorage.getItem(FILE_PEEK_WIDTH_STORAGE_KEY)).toBeNull()
    })

    it('keeps the width the reader has for a document that is no drawing', () => {
      useFilePreviewStore.getState().open(DOCUMENT, 'peek')

      expect(useFilePreviewStore.getState().peekWidth).toBe(FILE_PEEK_WIDTH_DEFAULT)
    })

    it('never narrows a dock the reader dragged wider', () => {
      useFilePreviewStore.getState().setPeekWidth(720)
      useFilePreviewStore.getState().open(FILE, 'peek')

      expect(useFilePreviewStore.getState().peekWidth).toBe(720)
    })

    it('widens when a drawing open as a page moves beside the conversation', () => {
      useFilePreviewStore.getState().open(FILE, 'modal')
      expect(useFilePreviewStore.getState().peekWidth).toBe(FILE_PEEK_WIDTH_DEFAULT)

      useFilePreviewStore.getState().peek()

      expect(useFilePreviewStore.getState().peekWidth).toBe(FILE_PEEK_WIDTH_DRAWING)
    })
  })

  describe('the peek width belongs to the reader, so it outlives the session', () => {
    it('remembers a width the reader dragged to', () => {
      useFilePreviewStore.getState().setPeekWidth(512)

      expect(useFilePreviewStore.getState().peekWidth).toBe(512)
      expect(window.localStorage.getItem(FILE_PEEK_WIDTH_STORAGE_KEY)).toBe('512')
    })

    it('adopts the remembered width on the next mount, and reports it back', () => {
      window.localStorage.setItem(FILE_PEEK_WIDTH_STORAGE_KEY, '640')

      expect(useFilePreviewStore.getState().restorePeekWidth()).toBe(640)
      expect(useFilePreviewStore.getState().peekWidth).toBe(640)
    })

    it('leaves the default alone when nothing is remembered', () => {
      expect(useFilePreviewStore.getState().restorePeekWidth()).toBeNull()
      expect(useFilePreviewStore.getState().peekWidth).toBe(320)
    })

    it('opens a phone on its side at 45% of its width, not 320px', () => {
      const real = window.matchMedia
      window.matchMedia = ((query: string) => ({ matches: query.includes('pointer: coarse') }) as MediaQueryList) as typeof window.matchMedia
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 852 })
      try {
        expect(useFilePreviewStore.getState().restorePeekWidth()).toBe(383)
        expect(useFilePreviewStore.getState().peekWidth).toBe(383)
      } finally {
        window.matchMedia = real
      }
    })

    it('lets the pane past the old 560px ceiling', () => {
      useFilePreviewStore.getState().setPeekWidth(700)

      expect(useFilePreviewStore.getState().peekWidth).toBe(700)
    })

    it('clamps to the bounds, coming and going', () => {
      useFilePreviewStore.getState().setPeekWidth(5000)
      expect(useFilePreviewStore.getState().peekWidth).toBe(FILE_PEEK_WIDTH_MAX)

      useFilePreviewStore.getState().setPeekWidth(10)
      expect(useFilePreviewStore.getState().peekWidth).toBe(FILE_PEEK_WIDTH_MIN)

      window.localStorage.setItem(FILE_PEEK_WIDTH_STORAGE_KEY, '5000')
      expect(readStoredPeekWidth()).toBe(FILE_PEEK_WIDTH_MAX)
    })

    it('refuses a stored value that is not a usable width', () => {
      window.localStorage.setItem(FILE_PEEK_WIDTH_STORAGE_KEY, 'wide-ish')
      expect(readStoredPeekWidth()).toBeNull()

      window.localStorage.setItem(FILE_PEEK_WIDTH_STORAGE_KEY, '')
      expect(readStoredPeekWidth()).toBeNull()
    })
  })
})
