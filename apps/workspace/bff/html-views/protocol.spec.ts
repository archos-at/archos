import { describe, expect, it } from 'vitest'
import {
  clampHtmlViewHeight,
  hostContextMessage,
  htmlViewThemeFragment,
  displayModeMessage,
  displayModeResult,
  KEY_DOWN_METHOD,
  LOG_MESSAGE_METHOD,
  MESSAGE_METHOD,
  messageResult,
  REQUEST_DISPLAY_MODE_METHOD,
  openableLink,
  OPEN_LINK_METHOD,
  parseFrameMessage,
  sanitizeThemeVariables,
  SIZE_CHANGED_METHOD,
} from './protocol'

const rpc = (method: string, params: unknown, extra: object = {}) => ({
  jsonrpc: '2.0',
  method,
  params,
  ...extra,
})

describe('parseFrameMessage', () => {
  it('accepts a size of 0, which a frame rendered off screen reports before it has a layout', () => {
    expect(parseFrameMessage(rpc(SIZE_CHANGED_METHOD, { height: 0 }))).toEqual({ kind: 'size', height: 0 })
  })

  it('accepts a size notification', () => {
    expect(parseFrameMessage(rpc(SIZE_CHANGED_METHOD, { height: 321 }))).toEqual({
      kind: 'size',
      height: 321,
    })
  })

  it('accepts a link request with an id and normalises the url', () => {
    expect(
      parseFrameMessage(rpc(OPEN_LINK_METHOD, { url: 'https://example.com' }, { id: 'link-1' }))
    ).toEqual({
      kind: 'link',
      id: 'link-1',
      url: 'https://example.com/',
    })
    expect(
      parseFrameMessage(rpc(OPEN_LINK_METHOD, { url: 'mailto:a@b.de' }, { id: 7 }))
    ).toMatchObject({ kind: 'link', id: 7 })
  })

  it('accepts an error report, cut to 500 characters', () => {
    expect(
      parseFrameMessage(rpc(LOG_MESSAGE_METHOD, { level: 'error', data: 'x'.repeat(900) }))
    ).toEqual({
      kind: 'error',
      message: 'x'.repeat(500),
    })
    expect(parseFrameMessage(rpc(LOG_MESSAGE_METHOD, { level: 'info', data: 'x' }))).toBeNull()
  })

  it('accepts only the forwarded key', () => {
    expect(parseFrameMessage(rpc(KEY_DOWN_METHOD, { key: 'Escape' }))).toEqual({
      kind: 'key',
      key: 'Escape',
    })
    expect(parseFrameMessage(rpc(KEY_DOWN_METHOD, { key: 'Enter' }))).toBeNull()
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>1</script>',
    'file:///etc/passwd',
    'blob:https://x/1',
    '/relative',
    'not a url',
  ])('rejects the link %s', (url) => {
    expect(parseFrameMessage(rpc(OPEN_LINK_METHOD, { url }, { id: 1 }))).toBeNull()
    expect(openableLink(url)).toBeNull()
  })

  it.each([
    ['null', null],
    ['a string', 'hello'],
    ['wrong version', { jsonrpc: '1.0', method: SIZE_CHANGED_METHOD, params: { height: 10 } }],
    ['no version', { method: SIZE_CHANGED_METHOD, params: { height: 10 } }],
    ['unknown method', rpc('ui/other', { height: 10 })],
    ['negative height', rpc(SIZE_CHANGED_METHOD, { height: -4 })],
    ['infinite height', rpc(SIZE_CHANGED_METHOD, { height: Infinity })],
    ['string height', rpc(SIZE_CHANGED_METHOD, { height: '100' })],
    ['link without id', rpc(OPEN_LINK_METHOD, { url: 'https://a.de' })],
    [
      'link with huge url',
      rpc(OPEN_LINK_METHOD, { url: `https://a.de/${'a'.repeat(5000)}` }, { id: 1 }),
    ],
    ['error without data', rpc(LOG_MESSAGE_METHOD, { level: 'error' })],
  ])('rejects %s', (_name, data) => {
    expect(parseFrameMessage(data)).toBeNull()
  })
})

describe('a proposed message (ui/message)', () => {
  const ask = (content: unknown, role = 'user', id: unknown = 'view-1') =>
    rpc(MESSAGE_METHOD, { role, content }, { id })
  const text = (value: string) => ({ type: 'text', text: value })

  it('accepts one text block from an agent view, as the standard array or a bare block, trimmed', () => {
    expect(parseFrameMessage(ask([text('  Was bedeutet das für das 1. OG?\n')]), 'agent')).toEqual({
      kind: 'ask',
      id: 'view-1',
      text: 'Was bedeutet das für das 1. OG?',
    })
    expect(parseFrameMessage(ask(text('Und im 2. OG?')), 'agent')).toMatchObject({ text: 'Und im 2. OG?' })
  })

  it('flattens control and direction characters to spaces', () => {
    expect(parseFrameMessage(ask([text('a\u202eb\u0000\tc')]), 'agent')).toMatchObject({ text: 'a b c' })
  })

  it('takes up to 500 characters and refuses more, never a cut question', () => {
    expect(parseFrameMessage(ask([text('x'.repeat(500))]), 'agent')).toMatchObject({ kind: 'ask' })
    expect(parseFrameMessage(ask([text('x'.repeat(501))]), 'agent')).toBeNull()
    expect(parseFrameMessage(ask([text('x'.repeat(5000))]), 'agent')).toBeNull()
  })

  it.each([
    ['an assistant role', ask([text('a')], 'assistant')],
    ['a system role', ask([text('a')], 'system')],
    ['an empty text', ask([text('   ')])],
    ['an image block', ask([{ type: 'image', data: 'x', mimeType: 'image/png' }])],
    ['two blocks', ask([text('a'), text('b')])],
    ['no blocks', ask([])],
    ['no id', rpc(MESSAGE_METHOD, { role: 'user', content: [text('a')] })],
  ])('refuses %s', (_name, data) => {
    expect(parseFrameMessage(data, 'agent')).toBeNull()
  })

  it('is ignored from foreign HTML, which gets no back-channel', () => {
    expect(parseFrameMessage(ask([text('a')]), 'foreign')).toBeNull()
    expect(parseFrameMessage(ask([text('a')]))).toBeNull()
  })

  it('answers isError when the host declined', () => {
    expect(messageResult('view-1', true)).toEqual({ jsonrpc: '2.0', id: 'view-1', result: {} })
    expect(messageResult(3, false)).toEqual({ jsonrpc: '2.0', id: 3, result: { isError: true } })
  })
})

describe('a display mode request (ui/request-display-mode)', () => {
  const request = (mode: unknown) => rpc(REQUEST_DISPLAY_MODE_METHOD, { mode }, { id: 'view-2' })

  it.each(['inline', 'fullscreen', 'pip'])('reads %s from an agent view', (mode) => {
    expect(parseFrameMessage(request(mode), 'agent')).toEqual({ kind: 'display-mode', id: 'view-2', mode })
  })

  it('refuses an unknown mode and anything from foreign HTML', () => {
    expect(parseFrameMessage(request('maximised'), 'agent')).toBeNull()
    expect(parseFrameMessage(request('fullscreen'), 'foreign')).toBeNull()
  })

  it('answers the mode set and tells the view through the host context', () => {
    expect(displayModeResult('view-2', 'inline')).toEqual({
      jsonrpc: '2.0',
      id: 'view-2',
      result: { mode: 'inline' },
    })
    expect(displayModeMessage('fullscreen')).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/host-context-changed',
      params: { displayMode: 'fullscreen', availableDisplayModes: ['inline', 'fullscreen'] },
    })
  })
})

describe('clampHtmlViewHeight', () => {
  it.each([
    [1, 80],
    [79.2, 80],
    [200.2, 201],
    [640, 640],
    [100000, 640],
  ])('%s -> %s', (input, expected) => expect(clampHtmlViewHeight(input)).toBe(expected))
})

describe('sanitizeThemeVariables', () => {
  it('drops names that are not custom properties and values that are not strings', () => {
    expect(
      sanitizeThemeVariables({
        '--ok': '#fff',
        color: 'red',
        '--UPPER': 'x',
        '--a b': 'x',
        '--n': 4,
        '--empty': '  ',
      })
    ).toEqual({ '--ok': '#fff' })
  })

  it('removes the characters that break out of a declaration', () => {
    const clean = sanitizeThemeVariables({ '--x': 'red;}</style><script>{a}' })
    expect(clean['--x']).toBe('red/stylescripta')
    expect(clean['--x']).not.toMatch(/[;{}<>]/)
  })

  it('caps the number of variables and the length of a value', () => {
    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`--v-${i}`, 'x']))
    expect(Object.keys(sanitizeThemeVariables(many))).toHaveLength(64)
    expect(sanitizeThemeVariables({ '--long': 'y'.repeat(1000) })['--long']).toHaveLength(400)
  })
})

describe('theme hand-over', () => {
  const theme = { appearance: 'dark' as const, variables: { '--a': '1;', bad: 'x' } }

  it('sends only clean variables in the host context', () => {
    expect(hostContextMessage(theme)).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/host-context-changed',
      params: { theme: 'dark', styles: { variables: { '--a': '1' } } },
    })
  })

  it('puts the theme into a fragment, which never reaches the server', () => {
    const fragment = htmlViewThemeFragment(theme)
    expect(fragment.startsWith('#view-theme=')).toBe(true)
    expect(JSON.parse(decodeURIComponent(fragment.slice('#view-theme='.length)))).toEqual({
      appearance: 'dark',
      variables: { '--a': '1' },
    })
  })
})
