import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { HTML_VIEW_SANDBOX } from '@/lib/html-views/compose'
import { htmlViewTheme, HTML_VIEW_DEFAULT_COLORS } from '@/lib/html-views/theme'
import { HtmlViewFrame } from './html-view-frame'

const THEME = htmlViewTheme(HTML_VIEW_DEFAULT_COLORS.light, 'light')
vi.mock('./use-html-view-theme', () => ({ useHtmlViewTheme: () => THEME }))

const size = (height: unknown) => ({
  jsonrpc: '2.0',
  method: 'ui/notifications/size-changed',
  params: { height },
})
const link = (url: string, id: string | number = 'link-1') => ({
  jsonrpc: '2.0',
  id,
  method: 'ui/open-link',
  params: { url },
})

const frame = () => screen.getByTestId('html-view-frame') as HTMLIFrameElement

const send = (data: unknown, source: MessageEventSource | null = frame().contentWindow) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source }))
  })

describe('HtmlViewFrame', () => {
  const open = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('open', open)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it.each([
    ['agent', 'src', { src: '/api/x/view' }],
    ['foreign', 'src', { src: '/api/documents/d/view' }],
    ['agent', 'srcDoc', { html: '<p>a</p>' }],
  ] as const)('sandboxes a %s view from %s without sharing the origin', (trust, _kind, source) => {
    render(<HtmlViewFrame title="Ansicht" source={source} trust={trust} />)

    const sandbox = frame().getAttribute('sandbox') ?? ''
    expect(sandbox.split(' ')).toContain('allow-scripts')
    expect(sandbox).not.toContain('allow-same-origin')
    expect(sandbox).not.toContain('allow-top-navigation')
    expect(sandbox).not.toContain('allow-popups')
    expect(frame().getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('uses the sandbox of its trust and carries the theme in the fragment of the address', () => {
    render(
      <HtmlViewFrame title="Ansicht" source={{ src: '/api/documents/d/view' }} trust="foreign" />
    )

    expect(frame().getAttribute('sandbox')).toBe(HTML_VIEW_SANDBOX.foreign)
    expect(frame().dataset.trust).toBe('foreign')
    expect(frame().getAttribute('src')).toMatch(/^\/api\/documents\/d\/view#view-theme=/)
  })

  it('renders inline html as an agent view with the policy embedded, whatever trust was asked', () => {
    render(<HtmlViewFrame title="Ansicht" source={{ html: '<p>a</p>' }} trust="foreign" />)

    expect(frame().dataset.trust).toBe('agent')
    expect(frame().getAttribute('sandbox')).toBe(HTML_VIEW_SANDBOX.agent)
    const doc = frame().getAttribute('srcdoc') ?? ''
    expect(doc).toContain('http-equiv="Content-Security-Policy"')
    expect(doc).toContain("connect-src 'none'")
    expect(doc).toContain('<p>a</p>')
    expect(frame().hasAttribute('src')).toBe(false)
  })

  it('applies the size an iframe reports, within the limits', () => {
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)

    send(size(300))
    expect(frame().style.height).toBe('300px')
    send(size(5000))
    expect(frame().style.height).toBe('640px')
    send(size(10))
    expect(frame().style.height).toBe('80px')
    expect(frame().dataset.status).toBe('ready')
  })

  it('ignores messages whose source is not its own iframe', () => {
    const onStatus = vi.fn()
    const onScriptError = vi.fn()
    const onEscape = vi.fn()
    render(
      <HtmlViewFrame
        title="Ansicht"
        source={{ src: '/v' }}
        onStatus={onStatus}
        onScriptError={onScriptError}
        onEscape={onEscape}
      />
    )
    const before = frame().style.height

    for (const source of [window, null, document.createElement('iframe').contentWindow]) {
      send(size(500), source)
      send(link('https://example.com'), source)
      send(
        { jsonrpc: '2.0', method: 'notifications/message', params: { level: 'error', data: 'x' } },
        source
      )
      send(
        { jsonrpc: '2.0', method: 'view/notifications/keydown', params: { key: 'Escape' } },
        source
      )
    }

    expect(frame().style.height).toBe(before)
    expect(open).not.toHaveBeenCalled()
    expect(onScriptError).not.toHaveBeenCalled()
    expect(onEscape).not.toHaveBeenCalled()
    expect(frame().dataset.status).toBe('loading')
  })

  it('asks before opening a link, naming the host, and answers the frame', () => {
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)
    const reply = vi.spyOn(frame().contentWindow as Window, 'postMessage')

    send(link('https://example.com/a'))

    expect(open).not.toHaveBeenCalled()
    expect(reply).toHaveBeenCalledWith({ jsonrpc: '2.0', id: 'link-1', result: {} }, '*')
    expect(screen.getAllByText(/example\.com/).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByTestId('html-view-link-open'))
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer')
    expect(screen.queryByTestId('html-view-link-open')).toBeNull()
  })

  it('never opens a link the user cancels', () => {
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)

    send(link('https://example.com/a'))
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }))

    expect(open).not.toHaveBeenCalled()
    expect(screen.queryByTestId('html-view-link-open')).toBeNull()
  })

  it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd'])(
    'never opens %s',
    (url) => {
      render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)
      send(link(url))
      expect(open).not.toHaveBeenCalled()
    }
  )

  it('forwards escape and script errors to its owner', () => {
    const onEscape = vi.fn()
    const onScriptError = vi.fn()
    render(
      <HtmlViewFrame
        title="Ansicht"
        source={{ src: '/v' }}
        onEscape={onEscape}
        onScriptError={onScriptError}
      />
    )

    send({ jsonrpc: '2.0', method: 'view/notifications/keydown', params: { key: 'Escape' } })
    send({
      jsonrpc: '2.0',
      method: 'notifications/message',
      params: { level: 'error', data: 'boom' },
    })

    expect(onEscape).toHaveBeenCalledTimes(1)
    expect(onScriptError).toHaveBeenCalledWith('boom')
  })

  it('marks itself failed and unmounts the frame when it stays silent', () => {
    vi.useFakeTimers()
    const onStatus = vi.fn()
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onStatus={onStatus} />)

    act(() => {
      frame().dispatchEvent(new Event('load'))
      vi.advanceTimersByTime(3000)
    })

    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    expect(onStatus).toHaveBeenLastCalledWith('failed')
  })

  it('stays ready when the loaded frame speaks in time', () => {
    vi.useFakeTimers()
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)
    act(() => {
      frame().dispatchEvent(new Event('load'))
    })
    send(size(200))
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(frame().dataset.status).toBe('ready')
  })

  it('stays ready when an off-screen frame reports no layout yet, and keeps its height until it has one', () => {
    vi.useFakeTimers()
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)
    const before = frame().style.height
    send(size(0))
    act(() => {
      frame().dispatchEvent(new Event('load'))
      vi.advanceTimersByTime(3000)
    })
    expect(frame().dataset.status).toBe('ready')
    expect(frame().style.height).toBe(before)

    send(size(250))
    expect(frame().style.height).toBe('250px')
  })

  it('treats a second load as a navigation by the view: failed, frame unmounted', () => {
    const onStatus = vi.fn()
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onStatus={onStatus} />)
    act(() => {
      frame().dispatchEvent(new Event('load'))
    })
    send(size(200))
    expect(frame().dataset.status).toBe('ready')

    act(() => {
      frame().dispatchEvent(new Event('load'))
    })

    expect(screen.queryByTestId('html-view-frame')).toBeNull()
    expect(onStatus).toHaveBeenLastCalledWith('failed')
  })

  it('stops listening once removed', () => {
    const onScriptError = vi.fn()
    const { unmount } = render(
      <HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onScriptError={onScriptError} />
    )
    const source = frame().contentWindow
    unmount()
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            jsonrpc: '2.0',
            method: 'notifications/message',
            params: { level: 'error', data: 'x' },
          },
          source,
        })
      )
    })
    expect(onScriptError).not.toHaveBeenCalled()
  })
})
