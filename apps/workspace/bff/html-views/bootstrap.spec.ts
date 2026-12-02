import { describe, expect, it } from 'vitest'
import { HTML_VIEW_BOOTSTRAP_SCRIPTS, THEME_STYLE_ID } from './bootstrap'
import { HTML_VIEW_BADGE_TONES, HTML_VIEW_BASE_CSS, HTML_VIEW_KIT_CLASSES, HTML_VIEW_KIT_CSS } from './kit'
import { HTML_VIEW_ROUTES } from './routes'
import {
  contrastRatio,
  graphicColorOn,
  HTML_VIEW_DEFAULT_THEMES,
  HTML_VIEW_THEME_VARIABLES,
  readableOn,
} from './theme'

describe('bootstrap script', () => {
  it.each(['agent', 'foreign'] as const)('parses as JavaScript and is a single line for %s trust', (trust) => {
    expect(() => new Function(HTML_VIEW_BOOTSTRAP_SCRIPTS[trust])).not.toThrow()
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS[trust]).not.toContain('\n')
  })

  it('only talks to its parent, and only forwards the keys it is allowed to', () => {
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).toContain('event.source !== window.parent')
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).toContain('["Escape"]')
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).toContain('event.isTrusted')
  })

  it('refuses links other than http, https and mailto', () => {
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).toContain('(https?|mailto):')
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).toContain(THEME_STYLE_ID)
  })
})

describe('kit and theme', () => {
  it('styles every class the kit names, so show_view can promise it', () => {
    for (const name of HTML_VIEW_KIT_CLASSES) expect(HTML_VIEW_KIT_CSS).toMatch(new RegExp(`\\.${name}(?![\\w-])`))
  })

  it('marks the selected tab and the primary button from the theme alone', () => {
    expect(HTML_VIEW_KIT_CSS).toContain('[aria-selected=true]')
    expect(HTML_VIEW_KIT_CSS).toContain('background:var(--primary);color:var(--primary-foreground)')
    expect(HTML_VIEW_KIT_CSS).not.toMatch(/#[0-9a-f]{3,6}\b/i)
  })

  it('styles every badge tone from the theme', () => {
    for (const tone of HTML_VIEW_BADGE_TONES) expect(HTML_VIEW_KIT_CSS).toContain(`.badge.${tone}`)
    expect(HTML_VIEW_BASE_CSS).toContain('var(--foreground)')
  })

  it('sets an icon the view draws inline at the size of its text', () => {
    expect(HTML_VIEW_BASE_CSS).toContain(
      ':where(svg.lucide){width:1.15em;height:1.15em;vertical-align:-0.2em;flex:none;stroke-width:2}'
    )
  })

  it.each(['light', 'dark'] as const)(
    'the %s default theme defines every variable once',
    (appearance) => {
      const theme = HTML_VIEW_DEFAULT_THEMES[appearance]
      expect(Object.keys(theme.variables).sort()).toEqual([...HTML_VIEW_THEME_VARIABLES].sort())
      expect(theme.appearance).toBe(appearance)
    }
  )

  it('moves a graphic colour until it reads on its background', () => {
    const background = '#ffffff'
    const adjusted = graphicColorOn('#eeee00', background)
    expect(contrastRatio(adjusted, background)).toBeGreaterThanOrEqual(3)
    expect(graphicColorOn('#000000', background)).toBe('#000000')
    expect(readableOn('#000000')).toBe('#ffffff')
    expect(readableOn('#ffffff')).toBe('#0f0e0d')
  })

  it('serves the views under the routes the response headers are configured for', () => {
    expect(HTML_VIEW_ROUTES).toContain('/api/conversations/:id/draft/view')
    expect(HTML_VIEW_ROUTES).toContain('/api/documents/:id/view')
  })
})

describe('peer connections', () => {
  it('takes WebRTC away before any author script runs', () => {
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent).toContain("'RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel'")
    expect(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent.indexOf('RTCPeerConnection')).toBeLessThan(HTML_VIEW_BOOTSTRAP_SCRIPTS.agent.indexOf('applyTheme'))
  })
})
