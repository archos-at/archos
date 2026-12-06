import { describe, expect, it } from 'vitest'
import { HTML_VIEW_BOOTSTRAP_SCRIPTS, THEME_STYLE_ID } from './bootstrap'
import {
  composeHtmlView,
  HTML_VIEW_SANDBOX,
  htmlViewDocumentPolicy,
  htmlViewResponsePolicy,
  stripDocumentOverrides,
} from './compose'
import { VIEW_FONTS } from './libraries'
import { HTML_VIEW_DEFAULT_THEMES } from './theme'

const NONCE = 'AbCdEfGhIjKlMnOpQrStUvWx'

const directives = (policy: string): string[] => policy.split('; ')

const ALWAYS = [
  "default-src 'none'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  'img-src data: blob:',
]

describe.each([
  ['agent', { trust: 'agent' as const }],
  ['foreign', { trust: 'foreign' as const, nonce: NONCE }],
])('response policy for %s trust', (_name, policy) => {
  const header = htmlViewResponsePolicy(policy)

  it('starts with a sandbox that never shares the origin or leaves the frame', () => {
    expect(header.startsWith('sandbox allow-scripts')).toBe(true)
    for (const forbidden of ['allow-same-origin', 'allow-top-navigation', 'allow-popups']) {
      expect(header).not.toContain(forbidden)
      expect(HTML_VIEW_SANDBOX[policy.trust]).not.toContain(forbidden)
    }
  })

  it('closes every channel out of the frame', () => {
    for (const directive of ALWAYS) expect(directives(header)).toContain(directive)
    expect(directives(header)).toContain("frame-ancestors 'self'")
    expect(header).not.toMatch(/img-src[^;]*https?:/)
  })
})

describe('trust specific script sources', () => {
  it('lets an agent view run inline scripts and the libraries on our own host, nothing from another', () => {
    for (const header of [htmlViewResponsePolicy({ trust: 'agent' }), htmlViewDocumentPolicy({ trust: 'agent' })]) {
      expect(directives(header)).toContain("script-src 'unsafe-inline' blob: 'self'")
      expect(header).not.toMatch(/https?:|\*/)
    }
  })

  it('never lets a foreign view load a script from our host', () => {
    const header = htmlViewResponsePolicy({ trust: 'foreign', nonce: NONCE })
    expect(directives(header).find((d) => d.startsWith('script-src'))).toBe(`script-src 'nonce-${NONCE}'`)
  })

  it('lets a foreign view run only its nonced bootstrap', () => {
    const header = htmlViewResponsePolicy({ trust: 'foreign', nonce: NONCE })
    expect(directives(header)).toContain(`script-src 'nonce-${NONCE}'`)
    const script = directives(header).find((d) => d.startsWith('script-src'))
    expect(script).not.toContain('unsafe-inline')
    expect(script).not.toMatch(/https?:/)
  })

  it.each([undefined, '', 'short', 'bad nonce with spaces!!', "x'; script-src *; '1234567890"])(
    'refuses a foreign view without a usable nonce (%s)',
    (nonce) => {
      expect(() => htmlViewResponsePolicy({ trust: 'foreign', nonce })).toThrow(/nonce/)
      expect(() => htmlViewDocumentPolicy({ trust: 'foreign', nonce })).toThrow(/nonce/)
      expect(() => composeHtmlView('<p>x</p>', { trust: 'foreign', nonce })).toThrow(/nonce/)
    }
  )

  it('lets an agent view submit forms inside the frame but never open modals', () => {
    expect(HTML_VIEW_SANDBOX.agent).toBe('allow-scripts allow-forms')
    expect(HTML_VIEW_SANDBOX.agent).not.toContain('allow-modals')
    expect(HTML_VIEW_SANDBOX.foreign).toBe('allow-scripts')
    expect(htmlViewResponsePolicy({ trust: 'agent' })).not.toContain('allow-modals')
  })

  it('the embedded policy has no sandbox and no frame-ancestors', () => {
    const embedded = htmlViewDocumentPolicy({ trust: 'agent' })
    expect(embedded).not.toContain('sandbox')
    expect(embedded).not.toContain('frame-ancestors')
    expect(embedded).toContain("connect-src 'none'")
  })
})

describe("the app's faces", () => {
  it('lets an agent view load fonts from our host, and a foreign view none', () => {
    for (const header of [htmlViewResponsePolicy({ trust: 'agent' }), htmlViewDocumentPolicy({ trust: 'agent' })]) {
      expect(directives(header)).toContain("font-src data: blob: 'self'")
    }
    expect(directives(htmlViewResponsePolicy({ trust: 'foreign', nonce: NONCE }))).toContain('font-src data:')
  })

  it('declares General Sans and Geist Mono from the staged files in an agent view only', () => {
    const agent = composeHtmlView('<p>a</p>', { trust: 'agent' })
    for (const font of VIEW_FONTS) expect(agent).toContain(`@font-face{font-family:"${font.family}";src:url(${font.url})`)
    expect(VIEW_FONTS.map((font) => font.family)).toEqual(['General Sans', 'Geist Mono'])
    expect(composeHtmlView('<p>a</p>', { trust: 'foreign', nonce: NONCE })).not.toContain('@font-face')
  })
})

describe('stripDocumentOverrides', () => {
  it.each([
    '<base href="https://evil.example/">',
    "<BASE HREF='//evil.example'>",
    '<base\nhref=x>',
    '<base href="a>b" target=_top/>',
    '<base/href="x">',
  ])('removes %s', (tag) => {
    expect(stripDocumentOverrides(`<p>a</p>${tag}<p>b</p>`)).toBe('<p>a</p><p>b</p>')
  })

  it.each([
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    "<META HTTP-EQUIV='Refresh' CONTENT='0'>",
    '<meta http-equiv=refresh content=0>',
    '<meta http-equiv = " refresh" content="0">',
    '<meta content="a>b" http-equiv="refresh">',
    '<meta http-equiv="refr&#101;sh" content="0">',
    '<meta http-equiv="refr&#x65;sh" content="0">',
    '<meta http-equiv="&#114;efresh" content="0">',
  ])('removes %s', (tag) => {
    expect(stripDocumentOverrides(`<i></i>${tag}<b></b>`)).toBe('<i></i><b></b>')
  })

  it('keeps other metas and look-alike tags', () => {
    const keep =
      '<meta charset="utf-8"><meta name="description" content="refresh"><meta http-equiv="content-type" content="text/html"><basefont size=3><metadata></metadata>'
    expect(stripDocumentOverrides(keep)).toBe(keep)
  })
})

describe('resource hints', () => {
  it.each([
    '<link rel="dns-prefetch" href="//evil.example">',
    "<LINK REL='preconnect' href='https://evil.example'>",
    '<link href="https://e.example" rel=prefetch>',
    '<link rel="prerender" href="https://e.example">',
    '<link rel="stylesheet preconnect" href="x">',
    '<link href="a>b" rel="dns-prefetch"/>',
    '<link rel="dns-&#112;refetch" href="//e.example">',
    '<link rel="pre&#x63;onnect" href="//e.example">',
  ])('strips %s', (tag) => {
    expect(stripDocumentOverrides(`<i></i>${tag}<b></b>`)).toBe('<i></i><b></b>')
    expect(composeHtmlView(tag, { trust: 'agent' })).not.toMatch(/<link/i)
  })

  it.each([
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/a.css">',
    '<link rel="icon" href="data:,">',
    '<link rel="modulepreload" href="https://esm.sh/x">',
  ])('keeps %s', (tag) => {
    expect(stripDocumentOverrides(tag)).toBe(tag)
  })
})

describe('composeHtmlView', () => {
  const author = '<script>window.mine=1</script><h1>Titel</h1>'

  it('puts our theme, styles and bootstrap before the author content', () => {
    const out = composeHtmlView(author, { trust: 'agent' })
    const theme = out.indexOf(`id="${THEME_STYLE_ID}"`)
    const base = out.indexOf('.stack')
    const boot = out.indexOf(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent)
    const mine = out.indexOf('window.mine')
    expect(theme).toBeGreaterThan(-1)
    expect(base).toBeGreaterThan(theme)
    expect(boot).toBeGreaterThan(base)
    expect(mine).toBeGreaterThan(boot)
  })

  it('keeps a leading doctype first and adds one when missing', () => {
    expect(composeHtmlView('  <!DOCTYPE html PUBLIC "x"><p>a</p>', { trust: 'agent' })).toMatch(
      /^\s*<!DOCTYPE html PUBLIC "x"><meta charset="utf-8">/
    )
    expect(
      composeHtmlView('<p>a</p>', { trust: 'agent' }).startsWith('<!doctype html><meta charset')
    ).toBe(true)
    expect(composeHtmlView('<p>a</p>', { trust: 'agent' }).match(/<!doctype/gi)).toHaveLength(1)
  })

  it('strips base and refresh from the author content, in the output', () => {
    const out = composeHtmlView(
      '<base href="//e.example"><meta http-equiv="refresh" content="0"><meta name="a" content="b"><p>x</p>',
      {
        trust: 'agent',
      }
    )
    expect(out).not.toMatch(/<base/i)
    expect(out).not.toMatch(/http-equiv="refresh"/i)
    expect(out).toContain('<meta name="a" content="b">')
  })

  it('cannot have its bootstrap closed early by a script end tag', () => {
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).not.toContain('</')
    const out = composeHtmlView('', { trust: 'agent' })
    const start = out.indexOf('<script>') + '<script>'.length
    const end = out.indexOf('</script>', start)
    expect(out.slice(start, end)).toBe(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent)
  })

  it('embeds the meta policy only when asked', () => {
    expect(composeHtmlView('<p>a</p>', { trust: 'agent' })).not.toContain(
      'http-equiv="Content-Security-Policy"'
    )
    const out = composeHtmlView('<p>a</p>', { trust: 'agent', embedPolicy: true })
    expect(out).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${htmlViewDocumentPolicy({ trust: 'agent' })}">`
    )
    expect(out.indexOf('Content-Security-Policy')).toBeLessThan(out.indexOf('<p>a</p>'))
  })

  it('puts the foreign nonce on our script and style tags only', () => {
    const out = composeHtmlView('<script>a()</script><style>p{}</style>', {
      trust: 'foreign',
      nonce: NONCE,
    })
    expect(out.match(new RegExp(`nonce="${NONCE}"`, 'g'))).toHaveLength(3)
    expect(out).toContain(`<script nonce="${NONCE}">`)
    expect(out).toContain('<script>a()</script><style>p{}</style>')
    expect(composeHtmlView('<p>a</p>', { trust: 'agent' })).not.toContain('nonce=')
  })

  it('renders a given theme as one root rule, and both schemes by default', () => {
    const fixed = composeHtmlView('', {
      trust: 'agent',
      theme: {
        appearance: 'dark',
        variables: { '--background': '#000', 'bad name': 'x', '--x': 'a;}</style>' },
      },
    })
    expect(fixed).toContain(':root{color-scheme:dark;--background:#000;--x:a/style;}')
    expect(fixed).not.toContain('bad name')
    const auto = composeHtmlView('', { trust: 'agent' })
    expect(auto).toContain('@media (prefers-color-scheme: dark)')
    expect(auto).toContain(HTML_VIEW_DEFAULT_THEMES.light.variables['--background'])
  })
})
