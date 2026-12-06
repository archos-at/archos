import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { HtmlView } from './html-view'
import { HtmlViewDialog, nextHtmlViewZoom } from './html-view-dialog'
import { HtmlViewAskProvider } from './view-host'

const frame = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>,
  byLayout: {} as Record<string, Record<string, unknown>>,
  inlineByTitle: {} as Record<string, Record<string, unknown>>,
}))
vi.mock('./html-view-frame', () => ({
  HtmlViewFrame: (props: {
    onStatus?: (s: string) => void
    onScriptError?: (m: string) => void
    onEscape?: () => void
    layout?: string
    title?: string
  }) => {
    frame.props = props
    frame.byLayout[props.layout ?? 'inline'] = props
    if (props.layout !== 'fill') frame.inlineByTitle[String(props.title)] = props
    return <div data-testid="html-view-frame" />
  },
}))
vi.mock('@/shared/components/CodeBlock', () => ({
  CodeBlock: ({ value }: { value: string }) => <pre data-testid="code">{value}</pre>,
}))

const status = (value: string) => {
  act(() => (frame.props?.onStatus as (s: string) => void)(value))
}

describe('HtmlView', () => {
  it('says when an inline view is taller than its frame and opens the whole view', async () => {
    const user = userEvent.setup()
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('ready')
    expect(screen.queryByTestId('html-view-expand')).toBeNull()

    act(() => (frame.props?.onOverflow as (o: boolean) => void)(true))
    expect(screen.getByTestId('html-view-overflow').className).not.toMatch(/absolute/)
    await user.click(screen.getByTestId('html-view-expand'))
    expect(screen.getByTestId('html-view-dialog')).toBeInTheDocument()
  })

  it('offers fullscreen only once the frame has spoken', async () => {
    const user = userEvent.setup()
    render(<HtmlView title="T" source={{ src: '/v' }} loadSource={async () => '<p>x</p>'} />)
    expect(screen.queryByTestId('html-view-fullscreen')).toBeNull()

    status('ready')
    await user.click(screen.getByTestId('html-view-fullscreen'))

    expect(screen.getByTestId('html-view-dialog')).toBeInTheDocument()
    expect(frame.props?.layout).toBe('fill')
  })

  it('opens the source in full screen when it can load the source itself', async () => {
    const user = userEvent.setup()
    render(<HtmlView title="T" source={{ src: '/v' }} loadSource={async () => '<p>quelle</p>'} />)
    status('ready')

    await user.click(screen.getByTestId('html-code-fence-source'))

    expect(screen.getByTestId('html-view-dialog')).toBeInTheDocument()
    expect(await screen.findByTestId('code')).toHaveTextContent('<p>quelle</p>')
  })

  it('offers no source without a way to read it', () => {
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('ready')
    expect(screen.queryByTestId('html-code-fence-source')).toBeNull()
  })

  it('replaces a silent frame by a failure notice', () => {
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('failed')

    expect(screen.getByTestId('html-view-failed')).toBeInTheDocument()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
  })

  it('keeps the source toggle in the failed state', async () => {
    const user = userEvent.setup()
    const onShowSource = vi.fn()
    render(<HtmlView title="T" source={{ src: '/v' }} onShowSource={onShowSource} />)
    status('failed')

    await user.click(screen.getByTestId('html-code-fence-source'))
    expect(onShowSource).toHaveBeenCalled()
  })

  it('scopes status and script error to the source', () => {
    const { rerender } = render(<HtmlView title="T" source={{ src: '/a' }} />)
    status('failed')
    rerender(<HtmlView title="T" source={{ src: '/a' }} />)
    expect(screen.getByTestId('html-view-failed')).toBeInTheDocument()

    rerender(<HtmlView title="T" source={{ src: '/b' }} />)
    expect(screen.queryByTestId('html-view-failed')).toBeNull()
    expect(screen.getByTestId('html-view-frame')).toBeInTheDocument()
    expect(screen.getByTestId('html-view')).toHaveAttribute('data-status', 'loading')

    status('ready')
    act(() => (frame.props?.onScriptError as (m: string) => void)('boom'))
    expect(screen.getByTestId('html-view-error')).toBeInTheDocument()
    rerender(<HtmlView title="T" source={{ src: '/c' }} />)
    status('ready')
    expect(screen.queryByTestId('html-view-error')).toBeNull()
  })

  it('shows a script error of the view', () => {
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('ready')
      act(() => (frame.props?.onScriptError as (m: string) => void)('boom'))

    expect(screen.getByTestId('html-view-error')).toHaveAttribute('title', 'boom')
  })
})

describe('HtmlViewDialog', () => {
  it('zooms in steps of a quarter between 50 and 200 percent', async () => {
    const user = userEvent.setup()
    render(<HtmlViewDialog open onClose={() => {}} title="T" source={{ src: '/v' }} />)
    const stage = () => screen.getByTestId('html-view-stage')

    await user.click(screen.getByTestId('html-view-zoom-in'))
    expect(stage()).toHaveAttribute('data-zoom', '125')
    await user.click(screen.getByTestId('html-view-zoom-reset'))
    expect(stage()).toHaveAttribute('data-zoom', '100')
    for (let i = 0; i < 4; i += 1) await user.click(screen.getByTestId('html-view-zoom-out'))
    expect(stage()).toHaveAttribute('data-zoom', '50')
    expect(screen.getByTestId('html-view-zoom-out')).toBeDisabled()
    expect(nextHtmlViewZoom(2, 1)).toBe(2)
    expect(nextHtmlViewZoom(0.5, -1)).toBe(0.5)
  })

  it('loads the source on demand and lists a download', async () => {
    const user = userEvent.setup()
    const loadSource = vi.fn().mockResolvedValue('<p>quelle</p>')
    render(
      <HtmlViewDialog
        open
        onClose={() => {}}
        title="T"
        source={{ src: '/v' }}
        loadSource={loadSource}
        download={{ href: '/d', name: 'a.html' }}
      />
    )
    expect(loadSource).not.toHaveBeenCalled()
    expect(screen.getByTestId('html-view-download')).toHaveAttribute('href', '/d')

    await user.click(screen.getByTestId('html-view-mode-source'))

    expect(await screen.findByTestId('code')).toHaveTextContent('<p>quelle</p>')
    expect(loadSource).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    await user.click(screen.getByTestId('html-view-mode-view'))
    expect(screen.getByTestId('html-view-frame')).toBeInTheDocument()
  })

  it('shows a notice when the source cannot be loaded', async () => {
    const user = userEvent.setup()
    render(
      <HtmlViewDialog
        open
        onClose={() => {}}
        title="T"
        source={{ src: '/v' }}
        loadSource={() => Promise.reject(new Error('x'))}
      />
    )
    await user.click(screen.getByTestId('html-view-mode-source'))
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.queryByTestId('code')).toBeNull()
  })

  it('shows the failure notice when the fullscreen frame fails and keeps the controls', () => {
    render(
      <HtmlViewDialog
        open
        onClose={() => {}}
        title="T"
        source={{ src: '/v' }}
        loadSource={async () => 'x'}
        download={{ href: '/d', name: 'a.html' }}
      />
    )
    status('failed')

    expect(screen.getByTestId('html-view-failed')).toBeInTheDocument()
    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    expect(screen.getByTestId('html-view-mode-source')).toBeInTheDocument()
    expect(screen.getByTestId('html-view-download')).toBeInTheDocument()
  })

  it('reloads the source for a new src and ignores superseded requests', async () => {
    const user = userEvent.setup()
    const resolvers: Array<(value: string) => void> = []
    const loadSource = vi.fn(() => new Promise<string>((resolve) => resolvers.push(resolve)))
    const { rerender } = render(
      <HtmlViewDialog open onClose={() => {}} title="T" source={{ src: '/v?1' }} loadSource={loadSource} />
    )
    await user.click(screen.getByTestId('html-view-mode-source'))
    expect(loadSource).toHaveBeenCalledTimes(1)

    rerender(
      <HtmlViewDialog open onClose={() => {}} title="T" source={{ src: '/v?2' }} loadSource={loadSource} />
    )
    expect(loadSource).toHaveBeenCalledTimes(2)
    await act(async () => resolvers[1]('<p>neu</p>'))
    await act(async () => resolvers[0]('<p>alt</p>'))

    expect(screen.getByTestId('code')).toHaveTextContent('<p>neu</p>')
    await user.click(screen.getByTestId('html-view-mode-view'))
    await user.click(screen.getByTestId('html-view-mode-source'))
    expect(loadSource).toHaveBeenCalledTimes(2)
  })

  it('makes the source container keyboard focusable', async () => {
    const user = userEvent.setup()
    render(
      <HtmlViewDialog
        open
        onClose={() => {}}
        title="T"
        source={{ html: '<p>x</p>' }}
      />
    )
    await user.click(screen.getByTestId('html-view-mode-source'))
    expect(screen.getByTestId('html-view-source')).toHaveAttribute('tabindex', '0')
  })

  it('has no mode switch without a source, and closes on the forwarded escape', () => {
    const onClose = vi.fn()
    render(<HtmlViewDialog open onClose={onClose} title="T" source={{ src: '/v' }} />)
    expect(screen.queryByTestId('html-view-mode-source')).toBeNull()
    ;(frame.props?.onEscape as () => void)()
    expect(onClose).toHaveBeenCalled()
  })
})

type ModeRequest = (mode: 'inline' | 'fullscreen') => 'inline' | 'fullscreen'

describe('HtmlView display modes and proposed messages', () => {
  const inline = () => frame.byLayout.inline
  const fill = () => frame.byLayout.fill

  it('opens full screen when the view asks, answers the mode set, and reports inline again on close', async () => {
    const user = userEvent.setup()
    render(<HtmlView title="T" source={{ src: '/v' }} />)
    status('ready')
    expect(inline().displayMode).toBe('inline')

    let answered: string | undefined
    act(() => {
      answered = (inline().onRequestDisplayMode as ModeRequest)('fullscreen')
    })

    expect(answered).toBe('fullscreen')
    expect(screen.getByTestId('html-view-dialog')).toBeInTheDocument()
    expect(fill().displayMode).toBe('fullscreen')
    expect(inline().displayMode).toBe('fullscreen')

    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('html-view-dialog')).toBeNull()
    expect(inline().displayMode).toBe('inline')
  })

  it('honours only one open view dialog at a time', () => {
    render(
      <>
        <HtmlView title="A" source={{ src: '/a' }} />
        <HtmlView title="B" source={{ src: '/b' }} />
      </>
    )
    const [a, b] = [frame.inlineByTitle.A, frame.inlineByTitle.B]
    act(() => {
      expect((a.onRequestDisplayMode as ModeRequest)('fullscreen')).toBe('fullscreen')
    })
    act(() => {
      expect((frame.inlineByTitle.B.onRequestDisplayMode as ModeRequest)('fullscreen')).toBe('inline')
    })
    expect(b).toBeDefined()
    expect(screen.getAllByTestId('html-view-dialog')).toHaveLength(1)
  })

  it('passes a proposed message to the chat for an agent view, never for foreign HTML', () => {
    const ask = vi.fn(() => true)
    const { rerender } = render(
      <HtmlViewAskProvider value={ask}>
        <HtmlView title="T" source={{ src: '/v' }} />
      </HtmlViewAskProvider>
    )
    ;(inline().onAsk as (text: string) => boolean)('Frage')
    expect(ask).toHaveBeenCalledWith('Frage')

    rerender(
      <HtmlViewAskProvider value={ask}>
        <HtmlView title="T" source={{ src: '/d' }} trust="foreign" />
      </HtmlViewAskProvider>
    )
    expect(inline().onAsk).toBeUndefined()
  })

  it('closes full screen once a message from it is accepted, so the person sees the composer', () => {
    const ask = vi.fn(() => true)
    render(
      <HtmlViewAskProvider value={ask}>
        <HtmlView title="T" source={{ src: '/v' }} />
      </HtmlViewAskProvider>
    )
    status('ready')
    act(() => {
      ;(inline().onRequestDisplayMode as ModeRequest)('fullscreen')
    })
    expect(inline().onAsk).toBeUndefined()

    act(() => {
      expect((fill().onAsk as (text: string) => boolean)('Frage')).toBe(true)
    })
    expect(screen.queryByTestId('html-view-dialog')).toBeNull()
  })
})
