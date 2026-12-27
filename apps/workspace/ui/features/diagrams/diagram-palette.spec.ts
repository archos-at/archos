import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { diagramThemeVariables, resetDiagramPaletteCache } from './diagram-palette'

const LIGHT = {
  '--card': '#fafaf9',
  '--foreground': '#0f0e0d',
  '--muted-foreground': '#5e5b57',
  '--muted': '#f2f1f0',
  '--accent': '#ececea',
}
const DARK = {
  '--card': '#1a1918',
  '--foreground': '#f5f4f2',
  '--muted-foreground': '#a6a39e',
  '--muted': '#2c2a27',
  '--accent': '#34312e',
}

function stubCanvas(): void {
  let fill = '#000000'
  const context = {
    get fillStyle(): string {
      return fill
    },
    set fillStyle(value: string) {
      if (/^#[0-9a-f]{6}$/i.test(value)) fill = value.toLowerCase()
    },
    clearRect: () => undefined,
    fillRect: () => undefined,
    getImageData: () => ({
      data: new Uint8ClampedArray([
        Number.parseInt(fill.slice(1, 3), 16),
        Number.parseInt(fill.slice(3, 5), 16),
        Number.parseInt(fill.slice(5, 7), 16),
        255,
      ]),
    }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  )
}

function stubTokens(): void {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    () =>
      ({
        getPropertyValue: (name: string) =>
          (document.documentElement.classList.contains('dark') ? DARK : LIGHT)[
            name as keyof typeof LIGHT
          ] ?? '',
      }) as unknown as CSSStyleDeclaration,
  )
}

beforeEach(() => {
  resetDiagramPaletteCache()
  document.documentElement.className = ''
})

afterEach(() => {
  vi.restoreAllMocks()
  document.documentElement.className = ''
})

describe('the palette is the product’s, not mermaid’s', () => {
  it('keeps every label at AA against the ground it is drawn on, in both themes', () => {
    stubCanvas()
    stubTokens()
    const channel = (c: number): number => {
      const v = c / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((at) => channel(Number.parseInt(hex.slice(at, at + 2), 16)))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }

    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') document.documentElement.classList.add('dark')
      const v = diagramThemeVariables(theme)
      if (!v) throw new Error('palette unavailable')
      expect(ratio(v.nodeTextColor as string, v.mainBkg as string)).toBeGreaterThanOrEqual(4.5)
      expect(ratio(v.textColor as string, v.clusterBkg as string)).toBeGreaterThanOrEqual(4.5)
      expect(ratio(v.lineColor as string, v.background as string)).toBeGreaterThanOrEqual(3)
      document.documentElement.className = ''
      resetDiagramPaletteCache()
    }
  })

  it('reads the paper palette while the reader is in dark mode, and puts the class back', () => {
    stubCanvas()
    stubTokens()
    document.documentElement.classList.add('dark')
    const paper = diagramThemeVariables('light')
    expect(paper?.background).toBe(LIGHT['--card'])
    expect(paper?.primaryTextColor).toBe(LIGHT['--foreground'])
    expect(paper?.darkMode).toBe(false)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })
})
