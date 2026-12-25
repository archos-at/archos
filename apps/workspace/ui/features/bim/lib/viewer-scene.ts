import type { LightingEnvironment, OverlayTheme, VisualEnhancementOptions } from '@ifc-lite/renderer'

export type ViewerTheme = 'light' | 'dark'

export const VIEWER_CLEAR_COLOR: Record<ViewerTheme, [number, number, number, number]> = {
  light: [0.949, 0.945, 0.937, 1],
  dark: [0.086, 0.086, 0.09, 1],
}

type Rgba = readonly [number, number, number, number]

/** Ink laid over the selected element's own lit colour at this share, so a slab keeps its shape and the outline carries the selection. */
export const SELECTION_SHARE = 0.4

export const SELECTION_INK: Record<ViewerTheme, Rgba> = {
  light: [0.045, 0.043, 0.04, SELECTION_SHARE],
  dark: [0.8, 0.78, 0.75, SELECTION_SHARE],
}

export const OUTLINE_INK: Record<ViewerTheme, Rgba> = {
  light: [15 / 255, 14 / 255, 13 / 255, 1],
  dark: [235 / 255, 235 / 255, 234 / 255, 1],
}

const HEX_INK = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i
const channel = (pair: string): number => parseInt(pair, 16) / 255

/** The page's `--ink` as sRGB, the neutral ink of every outline; the design's `--ink` where the page names none in hex. */
export function pageInk(theme: ViewerTheme): Rgba {
  const value = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue('--ink').trim()
  const hex = HEX_INK.exec(value)
  return hex ? [channel(hex[1]), channel(hex[2]), channel(hex[3]), 1] : OUTLINE_INK[theme]
}

/** The renderer's overlay theme in this theme: the selected element's fill and its outline in neutral ink, never the renderer's blue. */
export function viewerOverlayTheme(base: OverlayTheme, theme: ViewerTheme): OverlayTheme {
  return { ...base, selection: SELECTION_INK[theme], selectionOutline: pageInk(theme) }
}

const SUN_DIRECTION: [number, number, number] = [-0.42, 0.82, 0.39]

export function viewerEnvironment(theme: ViewerTheme): LightingEnvironment {
  const dark = theme === 'dark'
  return {
    sunDirection: SUN_DIRECTION,
    sunColor: dark ? [0.92, 0.93, 1] : [1, 0.985, 0.955],
    sunIntensity: dark ? 0.5 : 0.62,
    skyColor: dark ? [0.24, 0.26, 0.32] : [0.62, 0.65, 0.72],
    groundColor: dark ? [0.1, 0.095, 0.09] : [0.36, 0.33, 0.3],
    ambientIntensity: dark ? 0.42 : 0.38,
    fillIntensity: dark ? 0.2 : 0.16,
    rimIntensity: dark ? 0.26 : 0.14,
    exposure: dark ? 0.92 : 0.88,
    skyEnabled: false,
  }
}

export function viewerEnhancement(): VisualEnhancementOptions {
  return {
    enabled: true,
    edgeContrast: { enabled: true, intensity: 0.55 },
    contactShading: { quality: 'high', intensity: 0.7, radius: 0.6 },
    separationLines: { enabled: true, quality: 'high', intensity: 0.45, radius: 0.5 },
  }
}

export function viewerEnhancementCompact(): VisualEnhancementOptions {
  return {
    enabled: true,
    edgeContrast: { enabled: true, intensity: 0.5 },
    contactShading: { quality: 'low', intensity: 0.55, radius: 0.6 },
    separationLines: { enabled: false },
  }
}

export function readViewerTheme(): ViewerTheme {
  if (typeof document === 'undefined') return 'light'
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

export function observeViewerTheme(onChange: (theme: ViewerTheme) => void): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => {}
  }
  let current = readViewerTheme()
  const observer = new MutationObserver(() => {
    const next = readViewerTheme()
    if (next === current) return
    current = next
    onChange(next)
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observer.disconnect()
}
