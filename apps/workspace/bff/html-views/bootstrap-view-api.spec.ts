import { afterEach, describe, expect, it, vi } from 'vitest'
import { HTML_VIEW_BOOTSTRAP_SCRIPTS } from './bootstrap'
import {
  displayModeMessage,
  MESSAGE_METHOD,
  REQUEST_DISPLAY_MODE_METHOD,
  type HtmlViewTrust,
} from './protocol'

interface ViewApi {
  ask: (text: unknown) => boolean
  fullscreen: () => boolean
  readonly displayMode: string
}

const viewApi = () => (window as unknown as { view?: ViewApi }).view

const boot = (trust: HtmlViewTrust) => {
  const host = document.createElement('iframe')
  document.body.append(host)
  const parent = host.contentWindow as Window
  const postMessage = vi.spyOn(parent, 'postMessage').mockImplementation(() => undefined)
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent)
  new Function(HTML_VIEW_BOOTSTRAP_SCRIPTS[trust])()
  const sent = () =>
    postMessage.mock.calls
      .map(([message]) => message as { method?: string; id?: string; params?: unknown })
      .filter((message) => message.method === MESSAGE_METHOD || message.method === REQUEST_DISPLAY_MODE_METHOD)
  return { parent, sent }
}

afterEach(() => {
  vi.restoreAllMocks()
  delete (window as unknown as { view?: ViewApi }).view
  document.documentElement.removeAttribute('data-display-mode')
  document.body.replaceChildren()
})

describe('the view helpers in the frame', () => {
  it('are not defined for foreign HTML', () => {
    boot('foreign')
    expect(viewApi()).toBeUndefined()
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.foreign).not.toContain(MESSAGE_METHOD)
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.foreign).not.toContain(REQUEST_DISPLAY_MODE_METHOD)
  })

  it('view.ask proposes a user message as one text block, trimmed', () => {
    const { sent } = boot('agent')
    expect(viewApi()?.ask('  Was bedeutet das für das 1. OG?  ')).toBe(true)
    expect(sent()).toEqual([
      {
        jsonrpc: '2.0',
        id: 'view-1',
        method: MESSAGE_METHOD,
        params: { role: 'user', content: [{ type: 'text', text: 'Was bedeutet das für das 1. OG?' }] },
      },
    ])
  })

  it('view.ask sends nothing for an empty or oversized text', () => {
    const { sent } = boot('agent')
    expect(viewApi()?.ask('   ')).toBe(false)
    expect(viewApi()?.ask(undefined)).toBe(false)
    expect(viewApi()?.ask('x'.repeat(501))).toBe(false)
    expect(sent()).toEqual([])
  })

  it('view.fullscreen asks the host for full screen and follows the mode the host reports', () => {
    const { parent, sent } = boot('agent')
    expect(viewApi()?.displayMode).toBe('inline')
    expect(viewApi()?.fullscreen()).toBe(true)
    expect(sent()).toMatchObject([{ method: REQUEST_DISPLAY_MODE_METHOD, params: { mode: 'fullscreen' } }])

    window.dispatchEvent(new MessageEvent('message', { data: displayModeMessage('fullscreen'), source: parent }))
    expect(viewApi()?.displayMode).toBe('fullscreen')
    expect(document.documentElement.dataset.displayMode).toBe('fullscreen')

    window.dispatchEvent(new MessageEvent('message', { data: displayModeMessage('inline'), source: window }))
    expect(viewApi()?.displayMode).toBe('fullscreen')
  })

  it('is frozen, so a view script cannot rewire what it posts', () => {
    boot('agent')
    const api = viewApi() as ViewApi
    expect(Object.isFrozen(api)).toBe(true)
  })
})
