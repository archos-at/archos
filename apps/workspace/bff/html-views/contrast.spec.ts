import { describe, expect, it } from 'vitest'
import { BADGE_TEXT_TONE_SHARE, HTML_VIEW_BADGE_TONES, HTML_VIEW_KIT_CSS, HTML_VIEW_BASE_CSS } from './kit'
import { contrastRatio, HTML_VIEW_DEFAULT_COLORS, HTML_VIEW_DEFAULT_THEMES, readableOn } from './theme'

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const mix = (a: Rgb, b: Rgb, share: number): Rgb => a.map((v, i) => v * share + b[i] * (1 - share)) as Rgb

describe('badge label contrast', () => {
  it.each(['light', 'dark'] as const)("reaches 4.5:1 on the app's status tint in the %s palette", (appearance) => {
    const colors = HTML_VIEW_DEFAULT_COLORS[appearance]
    for (const tone of HTML_VIEW_BADGE_TONES) {
      const tint = colors[`${tone}Subtle`]
      const label = mix(rgb(colors[tone]), rgb(colors.foreground), BADGE_TEXT_TONE_SHARE / 100)
      expect(contrastRatio(hex(label), tint), `${appearance} ${tone}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(['light', 'dark'] as const)('reaches 4.5:1 for a plain badge in the %s palette', (appearance) => {
    const colors = HTML_VIEW_DEFAULT_COLORS[appearance]
    expect(contrastRatio(colors.mutedForeground, colors.muted)).toBeGreaterThanOrEqual(4.5)
  })

  it('writes the tint and the label mix into the kit', () => {
    expect(HTML_VIEW_KIT_CSS).toContain('background:var(--destructive-subtle)')
    expect(HTML_VIEW_KIT_CSS).toContain(`color-mix(in srgb,var(--destructive) ${BADGE_TEXT_TONE_SHARE}%,var(--foreground))`)
    expect(HTML_VIEW_KIT_CSS).toContain('background:var(--muted);color:var(--muted-foreground)')
  })
})

describe('table header row', () => {
  it('sits on an 8% ink fill in ink, apart from the 30% muted zebra rows, with a 35% ink rule below it', () => {
    expect(HTML_VIEW_KIT_CSS).toContain(':where(.table thead th){background:color-mix(in srgb,var(--foreground) 8%,transparent);color:var(--foreground);font-weight:500')
    expect(HTML_VIEW_KIT_CSS).toContain(':where(.table thead+tbody>tr:first-child>*){border-top:1px solid color-mix(in srgb,var(--foreground) 35%,transparent)}')
  })
})

describe('readableOn', () => {
  it.each(['light', 'dark'] as const)('gives every default %s fill a 4.5:1 foreground', (appearance) => {
    const variables = HTML_VIEW_DEFAULT_THEMES[appearance].variables
    for (const name of ['accent', 'destructive', 'warning', 'success', 'info'] as const) {
      const ratio = contrastRatio(variables[`--${name}-foreground`], variables[`--${name}`])
      expect(ratio, `${appearance} ${name}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps white or the ink where one already passes, and falls back to pure black or white otherwise', () => {
    expect(readableOn('#000000')).toBe('#ffffff')
    expect(readableOn('#ffffff')).toBe('#0f0e0d')
    expect(readableOn('#2a78d6')).toBe('#000000')
  })
})

describe('coarse pointer targets', () => {
  it('raises text fields to 16px and controls to 44px', () => {
    expect(HTML_VIEW_BASE_CSS).toContain('@media (pointer:coarse)')
    expect(HTML_VIEW_BASE_CSS).toMatch(/@media \(pointer:coarse\)\{[^@]*font-size:16px[^@]*min-height:44px[^@]*min-width:44px/)
  })
})
