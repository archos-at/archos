import type { JSX } from 'react'
import { beforeAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useFilePreviewStore } from '../stores/file-preview-store'
import type { FileItem } from './project-file-workspace'
import { ROVING_ITEM, rovingKey } from '../hooks/use-roving-focus'

const view = vi.hoisted(() => ({ mounts: 0, props: {} as Record<string, unknown>, onMount: (): void => undefined }))
const nav = vi.hoisted(() => ({ pathname: '/app/projects/p1/files' }))
const mobile = vi.hoisted(() => ({ is: false }))

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/hooks/use-is-mobile', () => ({
  useIsMobile: () => mobile.is,
}))

vi.mock('./document-view/document-view', async () => {
  const React = await import('react')
  return {
    DocumentView: function DocumentViewMock(props: Record<string, unknown>) {
      view.props = props
      React.useEffect(() => {
        view.mounts += 1
        view.onMount()
      }, [])
      const press = (name: string, onClick: unknown, key: string) =>
        typeof onClick === 'function'
          ? React.createElement('button', { key, type: 'button', onClick }, name)
          : null
      return React.createElement('div', { 'data-testid': 'document-view' }, [
        React.createElement('button', { key: 'a', type: 'button' }, 'view first'),
        press('Open as a page', props.onExpand, 'expand'),
        press('Close preview', props.onClose, 'close'),
        ...(['previous', 'next'] as const).map((direction) =>
          React.createElement(
            'button',
            {
              key: direction,
              type: 'button',
              'data-step': direction,
              disabled: !(props.steps as Record<string, unknown> | undefined)?.[direction],
              onClick: () => (props.onStep as (to: string) => void)(direction),
            },
            `step ${direction}`,
          ),
        ),
        React.createElement('input', { key: 'field', 'aria-label': 'a field' }),
        React.createElement('div', { key: 'pages', 'data-page-keys': '', 'data-testid': 'pages', tabIndex: 0 }),
        React.createElement('button', { key: 'b', type: 'button' }, 'view last'),
      ])
    },
  }
})

import { FilePreviewBridge, FilePreviewHost, METADATA_GRACE_POLLS, useFilePeekBesideChat } from './file-preview-host'
import { onDocumentsChanged } from '@/lib/documents/document-changes'
import { PRODUCT_NAME } from '@/lib/brand'
import { titleNoLongerShown, titleShown } from '../pages/lib/shown-titles'
import { DocumentView } from './document-view'

beforeAll(() => DocumentView.prefetch())

const FILE: FileItem = {
  id: 'doc-1',
  filename: 'model.ifc',
  displayName: null,
  fileSize: 12,
  contentType: 'application/x-step',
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

describe('FilePreviewHost', () => {
  beforeEach(() => {
    view.mounts = 0
    view.onMount = () => undefined
    nav.pathname = '/app/projects/p1/files'
    mobile.is = false
    useFilePreviewStore.setState({
      file: null,
      mode: 'modal',
      hidden: false,
      handoff: false,
      peekWidth: 320,
      context: {},
    })
  })

  afterEach(() => {
    useFilePreviewStore.setState({
      file: null,
      mode: 'modal',
      hidden: false,
      peekWidth: 320,
      context: {},
    })
  })

  it('names the browser tab after the open file, page or not, but leaves a chat its own name', () => {
    document.title = 'Files'
    useFilePreviewStore.getState().open({ ...FILE, displayName: 'Rohbau.ifc' }, 'modal', { projectId: 'p1', projectName: 'Haus am Hang' })
    const { rerender } = render(<FilePreviewHost />)
    expect(document.title).toBe(`Haus am Hang · Rohbau.ifc — ${PRODUCT_NAME}`)
    act(() => titleShown(FILE.id, 'Rohbau im Mai'))
    expect(document.title).toBe(`Haus am Hang · Rohbau im Mai — ${PRODUCT_NAME}`)
    act(() => titleNoLongerShown(FILE.id))
    act(() => useFilePreviewStore.getState().close())
    expect(document.title).toBe('Files')

    nav.pathname = '/app/projects/p1/chat/c1'
    act(() => useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' }))
    rerender(<FilePreviewHost presentation="split" />)
    expect(document.title).toBe('Files')
  })

  it('takes the focus when it opens, unless the page in it has its caret in the title already', () => {
    useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
    const { unmount } = render(<FilePreviewHost />)
    expect(screen.getByTestId('file-preview-host')).toHaveFocus()
    unmount()

    view.onMount = () => screen.getByRole('textbox', { name: 'a field' }).focus()
    render(<FilePreviewHost />)
    expect(screen.getByRole('textbox', { name: 'a field' })).toHaveFocus()
  })

  it.each([
    ['without a ring under a finger', true, { preventScroll: true, focusVisible: false }],
    ['as the browser shows it otherwise', false, { preventScroll: true }],
  ])('gives the focus back to what opened it, %s', (_how, isTouch, options) => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: isTouch && query.includes('coarse'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList)
    render(
      <>
        <button type="button">opener</button>
        <FilePreviewHost />
      </>
    )
    const opener = screen.getByRole('button', { name: 'opener' })
    opener.focus()
    act(() => useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' }))
    const focus = vi.spyOn(opener, 'focus')
    act(() => useFilePreviewStore.getState().close())
    expect(focus).toHaveBeenCalledExactlyOnceWith(options)
  })

  it('keeps the view mounted (parked) when Ask flips to peek while still on Files', () => {
    useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
    render(<FilePreviewHost />)

    expect(screen.getByTestId('document-view')).toBeInTheDocument()
    expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'parked')
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(view.mounts).toBe(1)
  })

  it('does not remount the view when the chat route lands', () => {
    useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
    const { rerender } = render(
      <FilePreviewBridge side={null}>
        <div>chat transcript</div>
      </FilePreviewBridge>,
    )
    expect(view.mounts).toBe(1)
    expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'parked')
    expect(view.props.visible).toBe(false)

    nav.pathname = '/app/projects/p1/chat'
    rerender(
      <FilePreviewBridge side={null}>
        <div>chat transcript</div>
      </FilePreviewBridge>,
    )

    expect(view.mounts).toBe(1)
    expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'peek')
    expect(view.props.visible).toBe(true)
    expect(screen.getByRole('complementary')).toBeInTheDocument()
    expect(screen.getByText('chat transcript')).toBeVisible()
  })

  it('peeks as a split pane so chat children stay visible', () => {
    nav.pathname = '/app/projects/p1/chat'
    useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
    render(
      <FilePreviewBridge side={null}>
        <div>chat transcript</div>
      </FilePreviewBridge>,
    )

    expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'peek')
    expect(screen.getByRole('complementary')).toBeInTheDocument()
    expect(screen.getByText('chat transcript')).toBeVisible()
    expect(screen.getByRole('separator')).toBeInTheDocument()
  })

  it('hides the split and parks the view without dropping the file', () => {
    nav.pathname = '/app/projects/p1/chat'
    useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
    const { rerender } = render(
      <FilePreviewBridge side={null}>
        <div>chat transcript</div>
      </FilePreviewBridge>,
    )
    expect(screen.getByRole('complementary')).toBeInTheDocument()

    useFilePreviewStore.getState().hide()
    rerender(
      <FilePreviewBridge side={null}>
        <div>chat transcript</div>
      </FilePreviewBridge>,
    )

    expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'parked')
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(screen.getByText('chat transcript')).toBeVisible()
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    expect(view.mounts).toBe(1)
  })

  it('opens on chat as a page over the conversation, not a split', () => {
    nav.pathname = '/app/projects/p1/chat'
    useFilePreviewStore.getState().open(FILE, 'expanded', { projectId: 'p1' })
    render(
      <FilePreviewBridge side={null}>
        <div>chat transcript</div>
      </FilePreviewBridge>,
    )

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'page')
    expect(screen.getByText('chat transcript')).toBeVisible()
    expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })

  describe('the open file settles while it is on screen', () => {
    const peekOnChat = (status: string, versionCount: number | null = null): void => {
      nav.pathname = '/app/projects/p1/chat'
      useFilePreviewStore.getState().open({ ...FILE, status, versionCount }, 'peek', { projectId: 'p1' })
    }

    it('picks up the version count from the settling poll after a re-upload', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ id: 'doc-1', status: 'failed', versionCount: 2 }),
      })
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        peekOnChat('processing', 1)
        render(
          <FilePreviewBridge side={null}>
            <div>chat transcript</div>
          </FilePreviewBridge>,
        )

        await act(async () => {
          await vi.advanceTimersByTimeAsync(5_000)
        })

        expect(useFilePreviewStore.getState().file).toMatchObject({ status: 'failed', versionCount: 2 })
        expect(view.props.file).toMatchObject({ status: 'failed', versionCount: 2 })
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    const statusBody = (overrides: Record<string, unknown>) => ({
      ok: true,
      json: async () => ({ id: 'doc-1', filename: 'model.ifc', status: 'completed', ...overrides }),
    })

    const settle = async (ticks: number): Promise<void> => {
      peekOnChat('processing')
      render(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
        </FilePreviewBridge>,
      )
      for (let i = 0; i < ticks; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4_000)
        })
      }
    }

    it('lands everything the status read carries, not only the status', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        statusBody({
          summary: 'Ein Brandschutzkonzept.',
          pageCount: 12,
          chunkCount: 40,
          contentTypes: ['text', 'drawing'],
          tags: ['Brandschutz'],
          versionCount: 2,
        }),
      )
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        await settle(1)

        expect(useFilePreviewStore.getState().file).toMatchObject({
          status: 'completed',
          summary: 'Ein Brandschutzkonzept.',
          pageCount: 12,
          chunkCount: 40,
          contentTypes: ['text', 'drawing'],
          tags: ['Brandschutz'],
          versionCount: 2,
        })
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    it('takes the reason with it when the content check holds the file back', async () => {
      const quarantine = { reasons: [{ kind: 'iban', count: 1, pages: [2] }], checked: 'full' }
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusBody({ status: 'quarantined', quarantine })))
      vi.useFakeTimers()
      try {
        await settle(1)
        expect(useFilePreviewStore.getState().file).toMatchObject({ status: 'quarantined', quarantine })
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    it('keeps asking after the terminal read until the summary arrives', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(statusBody({ summary: null }))
        .mockResolvedValueOnce(statusBody({ summary: null }))
        .mockResolvedValue(statusBody({ summary: 'Ein Grundriss.', pageCount: 3 }))
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        await settle(5)

        expect(useFilePreviewStore.getState().file).toMatchObject({ summary: 'Ein Grundriss.', pageCount: 3 })
        expect(fetchMock).toHaveBeenCalledTimes(3)
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    it('gives up on a summary that never comes after a bounded grace', async () => {
      const fetchMock = vi.fn().mockResolvedValue(statusBody({ summary: null }))
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        await settle(10)

        expect(fetchMock).toHaveBeenCalledTimes(1 + METADATA_GRACE_POLLS)
        expect(useFilePreviewStore.getState().file?.status).toBe('completed')
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    it('does not erase metadata it already has with a read that has not caught up', async () => {
      const fetchMock = vi.fn().mockResolvedValue(statusBody({ status: 'processing', summary: null, tags: null }))
      vi.stubGlobal('fetch', fetchMock)
      vi.useFakeTimers()
      try {
        nav.pathname = '/app/projects/p1/chat'
        useFilePreviewStore
          .getState()
          .open({ ...FILE, status: 'processing', summary: 'Schon da.', tags: ['Statik'] }, 'peek', { projectId: 'p1' })
        render(
          <FilePreviewBridge side={null}>
            <div>chat transcript</div>
          </FilePreviewBridge>,
        )
        await act(async () => {
          await vi.advanceTimersByTimeAsync(4_000)
        })

        expect(useFilePreviewStore.getState().file).toMatchObject({ summary: 'Schon da.', tags: ['Statik'] })
      } finally {
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })

    it('tells the document listings when the open file finishes', async () => {
      const changed = vi.fn()
      const off = onDocumentsChanged(changed)
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusBody({ summary: 'Fertig.' })))
      vi.useFakeTimers()
      try {
        await settle(1)

        expect(changed).toHaveBeenCalledTimes(1)
      } finally {
        off()
        vi.useRealTimers()
        vi.unstubAllGlobals()
      }
    })
  })

  describe('one view, told where it stands', () => {
    const renderOnChat = (mode: 'peek' | 'expanded'): void => {
      nav.pathname = '/app/projects/p1/chat'
      useFilePreviewStore.getState().open(FILE, mode, { projectId: 'p1' })
      render(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
        </FilePreviewBridge>,
      )
    }

    it('sits beside the conversation with no way back to name, and opens as a page from there', () => {
      renderOnChat('peek')
      expect(view.props).toMatchObject({ placement: 'beside', placeLabel: undefined })

      fireEvent.click(screen.getByRole('button', { name: 'Open as a page' }))

      expect(useFilePreviewStore.getState().mode).toBe('expanded')
      expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'page')
      expect(view.props).toMatchObject({ placement: 'page', placeLabel: 'Chat', onExpand: undefined })
      expect(view.mounts).toBe(1)
    })

    it('goes back beside the conversation when the page opened from it closes', () => {
      renderOnChat('expanded')

      fireEvent.click(screen.getByRole('button', { name: 'Close preview' }))

      expect(useFilePreviewStore.getState().mode).toBe('peek')
      expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
    })

    it('names the place a page opened from Documents goes back to, and closes there', () => {
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      render(<FilePreviewHost />)
      expect(view.props).toMatchObject({ placement: 'page', placeLabel: 'Documents' })

      fireEvent.click(screen.getByRole('button', { name: 'Close preview' }))

      expect(useFilePreviewStore.getState().file).toBeNull()
    })

    it.each([
      ['where the list was left', null, true],
      ['at the file walked to with the arrows, which may lie outside what was shown', 'doc-1', false],
    ])('gives the focus back %s', (_where, steppedTo, preventScroll) => {
      const card = document.createElement('button')
      card.setAttribute(ROVING_ITEM, rovingKey('file', 'doc-1'))
      document.body.append(card)
      const focused = vi.spyOn(card, 'focus')
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      useFilePreviewStore.setState({ steppedTo })
      render(<FilePreviewHost />)
      fireEvent.click(screen.getByRole('button', { name: 'Close preview' }))
      expect(focused).toHaveBeenLastCalledWith({ preventScroll })
      card.remove()
      useFilePreviewStore.setState({ steppedTo: null })
    })

    it('closes the page on Escape once nothing inside it took the key', () => {
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      render(<FilePreviewHost />)
      const inside = screen.getByRole('button', { name: 'view first' })
      inside.focus()

      inside.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
      fireEvent.keyDown(inside, { key: 'Escape' })
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      fireEvent.keyDown(inside, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('closes the page on Escape after the focus fell to the body', () => {
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      render(<FilePreviewHost />)
      ;(document.activeElement as HTMLElement).blur()

      fireEvent.keyDown(document.body, { key: 'Escape' })

      expect(useFilePreviewStore.getState().file).toBeNull()
    })
  })

  describe('dismissing the peek', () => {
    const renderPeekWithUndo = (): void => {
      nav.pathname = '/app/projects/p1/chat'
      useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
      render(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
          {/* Stands in for the composer's "About …" bar, which is what
              appears in the same commit the peek goes away in. */}
          <button type="button" data-testid="composer-show-file">
            Datei anzeigen
          </button>
        </FilePreviewBridge>,
      )
    }

    it('answers Escape from inside the pane', async () => {
      renderPeekWithUndo()
      const close = screen.getByRole('button', { name: /close preview/i })
      close.focus()

      await act(async () => {
        fireEvent.keyDown(close, { key: 'Escape' })
      })

      expect(useFilePreviewStore.getState().hidden).toBe(true)
      expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
    })

    it('answers Escape from the card in the chat that shows its file there', async () => {
      renderPeekWithUndo()
      const card = document.createElement('div')
      card.dataset.showsBeside = ''
      const line = card.appendChild(document.createElement('button'))
      document.body.append(card)

      await act(async () => {
        fireEvent.keyDown(line, { key: 'Escape' })
      })

      expect(useFilePreviewStore.getState().hidden).toBe(true)
      card.remove()
    })

    it('ignores Escape pressed outside it', async () => {
      renderPeekWithUndo()

      await act(async () => {
        fireEvent.keyDown(screen.getByText('chat transcript'), { key: 'Escape' })
      })

      expect(useFilePreviewStore.getState().hidden).toBe(false)
    })

    it('hands focus to the control that undoes it', async () => {
      renderPeekWithUndo()
      const close = screen.getByRole('button', { name: /close preview/i })
      close.focus()

      await act(async () => {
        fireEvent.click(close)
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
      })

      expect(document.activeElement).toBe(screen.getByTestId('composer-show-file'))
    })
  })

  describe('the page keeps the promise `aria-modal` makes', () => {
    const renderExpanded = ({ phone = true }: { phone?: boolean } = {}) => {
      mobile.is = phone
      nav.pathname = '/app/projects/p1/chat'
      useFilePreviewStore.getState().open(FILE, 'expanded', { projectId: 'p1' })
      render(
        <FilePreviewBridge side={null}>
          <button type="button">behind the scrim</button>
        </FilePreviewBridge>,
      )
    }

    it('is modal only on a phone, where it covers the whole screen', () => {
      renderExpanded()
      expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    })

    it('claims nothing on a wider screen, where the rail beside it works, and lets Tab out to it', () => {
      renderExpanded({ phone: false })
      expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-modal')

      const last = screen.getByRole('button', { name: 'view last' })
      last.focus()
      fireEvent.keyDown(document, { key: 'Tab' })
      expect(document.activeElement).toBe(last)
    })

    it('takes the page it covers away from Tab and the screen reader, and nothing beside it, until it closes', () => {
      nav.pathname = '/app/projects/p1/files'
      useFilePreviewStore.getState().reveal(FILE, { projectId: 'p1' })
      render(
        <>
          <nav data-testid="rail" />
          <main id="main-content">
            <FilePreviewBridge side={null}>
              <button type="button">covered</button>
            </FilePreviewBridge>
          </main>
        </>,
      )
      expect(screen.getByText('covered').closest('[inert]')).not.toBeNull()
      expect(screen.getByTestId('rail').closest('[inert]')).toBeNull()
      expect(screen.getByTestId('file-preview-host').closest('[inert]')).toBeNull()

      act(() => useFilePreviewStore.getState().close())
      expect(screen.getByText('covered').closest('[inert]')).toBeNull()
    })

    it('wraps Tab at the end back to the beginning', () => {
      renderExpanded()
      const last = screen.getByRole('button', { name: 'view last' })
      last.focus()

      fireEvent.keyDown(document, { key: 'Tab' })

      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'view first' }))
    })

    it('wraps Shift+Tab at the beginning back to the end', () => {
      renderExpanded()
      const first = screen.getByRole('button', { name: 'view first' })
      first.focus()

      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })

      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'view last' }))
    })

    it('leaves Tab alone in the peek, which is not modal', () => {
      nav.pathname = '/app/projects/p1/chat'
      useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
      render(
        <FilePreviewBridge side={null}>
          <button type="button">in the conversation</button>
        </FilePreviewBridge>,
      )
      const outside = screen.getByRole('button', { name: 'in the conversation' })
      outside.focus()

      fireEvent.keyDown(document, { key: 'Tab' })

      expect(document.activeElement).toBe(outside)
    })
  })

  describe('← and → step through the files of the list it was opened from', () => {
    const [FIRST, SECOND, THIRD] = ['a', 'b', 'c'].map((id) => ({ ...FILE, id, filename: `${id}.pdf` }))
    const openIn = (file: FileItem) => {
      const files = [FIRST, SECOND, THIRD]
      const reveal = (id: string) => useFilePreviewStore.getState().reveal(files.find((one) => one.id === id)!, {})
      useFilePreviewStore.setState({ walk: { files, complete: true, open: reveal } })
      reveal(file.id)
      render(<FilePreviewHost />)
    }
    const shown = () => useFilePreviewStore.getState().file?.id
    const panel = () => screen.getByTestId('file-preview-host')

    afterEach(() => useFilePreviewStore.setState({ walk: null, steppedTo: null }))

    it('goes one file on and one back, and stays at the end', () => {
      openIn(SECOND)
      fireEvent.keyDown(panel(), { key: 'ArrowRight' })
      expect(shown()).toBe('c')
      fireEvent.keyDown(panel(), { key: 'ArrowRight' })
      expect(shown()).toBe('c')
      fireEvent.keyDown(panel(), { key: 'ArrowLeft' })
      expect(shown()).toBe('b')
    })

    it('says which file is open now', () => {
      openIn(FIRST)
      fireEvent.keyDown(panel(), { key: 'ArrowRight' })
      expect(screen.getByTestId('file-preview-position')).toHaveTextContent('b.pdf. File 2 of 3')
    })

    it('lets the pages of the document turn first', () => {
      openIn(FIRST)
      const pages = screen.getByTestId('pages')
      const turns = vi.fn((event: Event) => event.preventDefault())
      pages.addEventListener('keydown', turns, { once: true })
      fireEvent.keyDown(panel(), { key: 'ArrowRight' })
      expect(turns).toHaveBeenCalledTimes(1)
      expect(shown()).toBe('a')
      fireEvent.keyDown(panel(), { key: 'ArrowRight' })
      expect(shown()).toBe('b')
    })

    it('leaves the arrows to a field, a held key and a chord', () => {
      openIn(FIRST)
      fireEvent.keyDown(screen.getByLabelText('a field'), { key: 'ArrowRight' })
      fireEvent.keyDown(panel(), { key: 'ArrowRight', repeat: true })
      fireEvent.keyDown(panel(), { key: 'ArrowRight', altKey: true })
      expect(shown()).toBe('a')
    })

    it('leaves them to a drawing zoomed wider than its frame', () => {
      openIn(FIRST)
      const pages = screen.getByTestId('pages')
      pages.style.overflowX = 'auto'
      Object.defineProperty(pages, 'scrollWidth', { value: 900 })
      Object.defineProperty(pages, 'clientWidth', { value: 300 })
      fireEvent.keyDown(pages, { key: 'ArrowRight' })
      expect(shown()).toBe('a')
    })

    it('offers no steps to a file opened from no list', () => {
      useFilePreviewStore.getState().reveal(FILE, {})
      render(<FilePreviewHost />)
      expect(view.props.steps).toBeUndefined()
    })
  })

  describe('carrying the file from Files to the conversation', () => {
    it('holds the viewer open while the router is still moving', () => {
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      const { rerender } = render(<FilePreviewHost />)
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      act(() => {
        useFilePreviewStore.getState().peek()
        useFilePreviewStore.getState().beginHandoff()
      })
      rerender(<FilePreviewHost />)

      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'page')
      expect(view.props).toMatchObject({ placement: 'page' })
      expect(view.mounts).toBe(1)
    })

    it('hands over the moment the conversation is on screen, and lets go', () => {
      useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
      act(() => useFilePreviewStore.getState().beginHandoff())
      const { rerender } = render(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
        </FilePreviewBridge>,
      )

      nav.pathname = '/app/projects/p1/chat'
      rerender(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
        </FilePreviewBridge>,
      )

      expect(screen.getByRole('complementary')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(useFilePreviewStore.getState().handoff).toBe(false)
      expect(view.mounts).toBe(1)
    })

    it('still parks when the reader simply walks away', () => {
      useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
      nav.pathname = '/app/projects/p1/settings'
      render(<FilePreviewHost />)

      expect(screen.getByTestId('file-preview-host')).toHaveAttribute('data-mode', 'parked')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  describe('going to another page of the same project', () => {
    const page = (content: string) => (
      <FilePreviewBridge side={null}>
        <div>{content}</div>
      </FilePreviewBridge>
    )

    afterEach(() => window.history.replaceState(null, '', '/'))

    it('leaves the open file, so the page gone to is not covered by it', () => {
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      const { rerender } = render(page('files'))
      expect(screen.getByRole('dialog')).toBeInTheDocument()

      nav.pathname = '/app/projects/p1/settings'
      rerender(page('settings'))

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.getByText('settings')).toBeVisible()
      expect(useFilePreviewStore.getState().file).toBeNull()
    })

    it('keeps the file the page gone to asks for by its address', () => {
      useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
      nav.pathname = '/app/projects/p1/chat'
      const { rerender } = render(page('chat'))

      window.history.replaceState(null, '', `/app/projects/p1/files?doc=${FILE.id}`)
      nav.pathname = '/app/projects/p1/files'
      rerender(page('files'))

      expect(useFilePreviewStore.getState().file?.id).toBe(FILE.id)
    })
  })

  describe('no gesture on this surface is one-way', () => {
    const renderSplit = () =>
      render(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
        </FilePreviewBridge>,
      )

    beforeEach(() => {
      nav.pathname = '/app/projects/p1/chat'
      useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
    })

    it('leaves a way back at the edge the document went out through', async () => {
      const { rerender } = renderSplit()
      expect(screen.queryByTestId('file-peek-restore')).not.toBeInTheDocument()

      useFilePreviewStore.getState().hide()
      rerender(
        <FilePreviewBridge side={null}>
          <div>chat transcript</div>
        </FilePreviewBridge>,
      )
      const restore = screen.getByTestId('file-peek-restore')
      expect(restore).toBeInTheDocument()

      await act(async () => {
        fireEvent.click(restore)
      })

      expect(useFilePreviewStore.getState().hidden).toBe(false)
      expect(screen.getByRole('complementary')).toBeInTheDocument()
      expect(screen.queryByTestId('file-peek-restore')).not.toBeInTheDocument()
    })
  })

  it('ends a page on the phone where the keyboard begins, also after the browser has panned it, and gives the room back', () => {
    mobile.is = true
    const keyboard = Object.assign(new EventTarget(), { height: 330, offsetTop: 0, scale: 1 })
    vi.stubGlobal('visualViewport', keyboard)
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run()
      return 0
    })
    const layout = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(664)
    useFilePreviewStore.getState().open(FILE, 'modal', { projectId: 'p1' })
    render(<FilePreviewHost />)
    const panel = screen.getByTestId('file-preview-host')
    expect(panel).toHaveStyle({ top: '0px', height: '330px' })
    act(() => void Object.assign(keyboard, { offsetTop: 120 }).dispatchEvent(new Event('scroll')))
    expect(panel).toHaveStyle({ top: '120px', height: '330px' })
    act(() => void Object.assign(keyboard, { height: 664, offsetTop: 0 }).dispatchEvent(new Event('resize')))
    expect(panel.style.height).toBe('')
    layout.mockRestore()
    vi.unstubAllGlobals()
  })

  describe('useFilePeekBesideChat — the one answer to "is the file on screen?"', () => {
    const Probe = (): JSX.Element => (
      <span data-testid="beside">{String(useFilePeekBesideChat())}</span>
    )
    const answer = (): string => screen.getByTestId('beside').textContent ?? ''

    beforeEach(() => {
      useFilePreviewStore.getState().open(FILE, 'peek', { projectId: 'p1' })
      nav.pathname = '/app/projects/p1/chat'
    })

    it('is true for a peek beside the conversation', () => {
      render(<Probe />)
      expect(answer()).toBe('true')
    })

    it.each([
      ['the reader is on a phone', () => { mobile.is = true }],
      ['the reader has walked to another section', () => { nav.pathname = '/app/projects/p1/files' }],
      ['the peek was dismissed', () => useFilePreviewStore.getState().hide()],
    ])('is false when %s', (_label, arrange) => {
      arrange()
      render(<Probe />)

      expect(answer()).toBe('false')
    })
  })
  it('keeps a late answer about one document off the document that is open now', () => {
    useFilePreviewStore.setState({ file: FILE, mode: 'modal', hidden: false })
    render(<FilePreviewHost />)
    const before = view.props as {
      onRenamed: (id: string, name: string) => void
      onAssigneesChanged: (assignees: FileItem['assignees']) => void
    }

    act(() => useFilePreviewStore.setState({ file: { ...FILE, id: 'doc-2' } }))
    act(() => {
      before.onRenamed('doc-1', 'Undone name')
      before.onAssigneesChanged([])
    })

    expect(useFilePreviewStore.getState().file).toEqual({ ...FILE, id: 'doc-2' })
  })

})
