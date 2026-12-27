import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { htmlViewTheme, HTML_VIEW_DEFAULT_COLORS } from '@/lib/html-views/theme'
import { HtmlViewFrame, VIEW_ASK_INTERVAL_MS } from './html-view-frame'

const THEME = htmlViewTheme(HTML_VIEW_DEFAULT_COLORS.light, 'light')
vi.mock('./use-html-view-theme', () => ({ useHtmlViewTheme: () => THEME }))

const ask = (text: string, id = 'view-1') => ({
  jsonrpc: '2.0',
  id,
  method: 'ui/message',
  params: { role: 'user', content: [{ type: 'text', text }] },
})
const requestMode = (mode: string, id = 'view-2') => ({
  jsonrpc: '2.0',
  id,
  method: 'ui/request-display-mode',
  params: { mode },
})

const frame = () => screen.getByTestId('html-view-frame') as HTMLIFrameElement
const send = (data: unknown) =>
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source: frame().contentWindow }))
  })
const replies = () => vi.spyOn(frame().contentWindow as Window, 'postMessage')

const activation = { isActive: true }
const onScreen = { top: 10, left: 10, bottom: 300, right: 600, width: 590, height: 290 } as DOMRect

describe('HtmlViewFrame as host of ui/message and ui/request-display-mode', () => {
  beforeEach(() => {
    activation.isActive = true
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { userActivation: activation }))
    vi.spyOn(HTMLIFrameElement.prototype, 'getBoundingClientRect').mockReturnValue(onScreen)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('hands a proposed message to its owner, never sends it, and answers the view', () => {
    const onAsk = vi.fn(() => true)
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onAsk={onAsk} />)
    const reply = replies()

    send(ask('  Was bedeutet das für das 1. OG? '))

    expect(onAsk).toHaveBeenCalledExactlyOnceWith('Was bedeutet das für das 1. OG?')
    expect(reply).toHaveBeenCalledWith({ jsonrpc: '2.0', id: 'view-1', result: {} }, '*')
  })

  it('lets one message through per interval, so a script loop cannot spam the composer', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const onAsk = vi.fn(() => true)
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onAsk={onAsk} />)
    const reply = replies()

    for (let i = 0; i < 20; i++) send(ask(`Frage ${i}`, `view-${i}`))
    expect(onAsk).toHaveBeenCalledTimes(1)
    expect(reply).toHaveBeenLastCalledWith({ jsonrpc: '2.0', id: 'view-19', result: { isError: true } }, '*')

    vi.setSystemTime(Date.now() + VIEW_ASK_INTERVAL_MS)
    send(ask('Später'))
    expect(onAsk).toHaveBeenLastCalledWith('Später')
  })

  it.each([
    ['without a person acting', () => (activation.isActive = false)],
    [
      'while the frame is scrolled out of sight',
      () =>
        vi
          .spyOn(HTMLIFrameElement.prototype, 'getBoundingClientRect')
          .mockReturnValue({ ...onScreen, top: -900, bottom: -600 } as DOMRect),
    ],
  ])('declines a message %s', (_name, arrange) => {
    arrange()
    const onAsk = vi.fn(() => true)
    render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onAsk={onAsk} />)
    const reply = replies()

    send(ask('Frage'))

    expect(onAsk).not.toHaveBeenCalled()
    expect(reply).toHaveBeenCalledWith({ jsonrpc: '2.0', id: 'view-1', result: { isError: true } }, '*')
  })

  it('ignores both methods from foreign HTML', () => {
    const onAsk = vi.fn(() => true)
    const onRequestDisplayMode = vi.fn(() => 'fullscreen' as const)
    render(
      <HtmlViewFrame
        title="Ansicht"
        source={{ src: '/api/documents/d/view' }}
        trust="foreign"
        onAsk={onAsk}
        onRequestDisplayMode={onRequestDisplayMode}
      />
    )
    const reply = replies()

    send(ask('Frage'))
    send(requestMode('fullscreen'))

    expect(onAsk).not.toHaveBeenCalled()
    expect(onRequestDisplayMode).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalled()
  })

  it('answers the mode its owner set, and declines picture-in-picture', () => {
    const onRequestDisplayMode = vi.fn(() => 'fullscreen' as const)
    render(
      <HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onRequestDisplayMode={onRequestDisplayMode} />
    )
    const reply = replies()

    send(requestMode('pip', 'view-1'))
    expect(reply).toHaveBeenLastCalledWith({ jsonrpc: '2.0', id: 'view-1', result: { mode: 'inline' } }, '*')

    send(requestMode('fullscreen'))
    expect(onRequestDisplayMode).toHaveBeenCalledExactlyOnceWith('fullscreen')
    expect(reply).toHaveBeenLastCalledWith({ jsonrpc: '2.0', id: 'view-2', result: { mode: 'fullscreen' } }, '*')
  })

  it('keeps a view inline that asks for full screen without a person acting, or again at once', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const onRequestDisplayMode = vi.fn(() => 'inline' as const)
    render(
      <HtmlViewFrame title="Ansicht" source={{ src: '/v' }} onRequestDisplayMode={onRequestDisplayMode} />
    )

    activation.isActive = false
    send(requestMode('fullscreen'))
    expect(onRequestDisplayMode).not.toHaveBeenCalled()

    activation.isActive = true
    send(requestMode('fullscreen'))
    send(requestMode('fullscreen'))
    expect(onRequestDisplayMode).toHaveBeenCalledTimes(1)
  })

  it('tells an agent view its display mode when it loads and when it changes', () => {
    const { rerender } = render(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} />)
    const reply = replies()
    const context = (displayMode: string) => ({
      jsonrpc: '2.0',
      method: 'ui/notifications/host-context-changed',
      params: { displayMode, availableDisplayModes: ['inline', 'fullscreen'] },
    })

    act(() => {
      frame().dispatchEvent(new Event('load'))
    })
    expect(reply).toHaveBeenCalledWith(context('inline'), '*')

    rerender(<HtmlViewFrame title="Ansicht" source={{ src: '/v' }} displayMode="fullscreen" />)
    expect(reply).toHaveBeenLastCalledWith(context('fullscreen'), '*')
    expect(frame().dataset.displayMode).toBe('fullscreen')
  })
})
