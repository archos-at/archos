import { describe, expect, it } from 'vitest'
import { HTML_VIEW_BOOTSTRAP_SCRIPTS, THEME_STYLE_ID } from './bootstrap'
import { HTML_VIEW_ROUTES } from './routes'
import {
  contrastRatio,
  graphicColorOn,
  HTML_VIEW_DEFAULT_THEMES,
  HTML_VIEW_THEME_VARIABLES,
  readableOn,
} from './theme'

describe('bootstrap script', () => {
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
