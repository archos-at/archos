import { describe, expect, it } from 'vitest'
import {
  clampHtmlViewHeight,
  hostContextMessage,
  htmlViewThemeFragment,
  KEY_DOWN_METHOD,
  LOG_MESSAGE_METHOD,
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
