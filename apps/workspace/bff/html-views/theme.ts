import type { HtmlViewAppearance, HtmlViewTheme } from './protocol'

export interface HtmlViewColors {
  background: string
  foreground: string
  muted: string
  mutedForeground: string
  card: string
  popover: string
  secondary: string
  border: string
  input: string
  ring: string
  primary: string
  primaryForeground: string
  graphic: string
  destructive: string
  warning: string
  success: string
  info: string
  successSubtle: string
  warningSubtle: string
  infoSubtle: string
  destructiveSubtle: string
  chart: readonly [string, string, string, string, string]
}

export interface HtmlViewFonts {
  sans: string
  mono: string
}

export const HTML_VIEW_FONTS: HtmlViewFonts = {
  sans: '"General Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "Helvetica Neue", Arial, sans-serif',
  mono: '"Geist Mono", "SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
}

export const HTML_VIEW_RADIUS = '8px'

export const HTML_VIEW_DEFAULT_COLORS: Readonly<Record<HtmlViewAppearance, HtmlViewColors>> = {
  light: {
    background: '#fafaf9',
    foreground: '#0f0e0d',
    muted: '#f2f1f0',
    mutedForeground: '#5e5b57',
    card: '#ffffff',
    popover: '#ffffff',
    secondary: '#f2f1f0',
    border: 'rgb(28 30 33 / 0.08)',
    input: 'rgb(28 30 33 / 0.12)',
    ring: '#7d7a76',
    primary: '#0f0e0d',
    primaryForeground: '#fafaf9',
    graphic: '#2a78d6',
    destructive: '#c14a38',
    warning: '#96690e',
    success: '#0f7a3d',
    info: '#1c47ab',
    successSubtle: '#e0f1e6',
    warningSubtle: '#f8eed6',
    infoSubtle: '#e6edfb',
    destructiveSubtle: '#f9e7e3',
    chart: ['#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#4a3aa7'],
  },
  dark: {
    background: '#0e0e0d',
    foreground: '#ebebea',
    muted: '#171716',
    mutedForeground: '#a3a19e',
    card: '#222120',
    popover: '#2a2928',
    secondary: '#171716',
    border: 'rgb(245 244 242 / 0.1)',
    input: 'rgb(245 244 242 / 0.16)',
    ring: '#959390',
    primary: '#ebebea',
    primaryForeground: '#0e0e0d',
    graphic: '#3987e5',
    destructive: '#e0705c',
    warning: '#d9a441',
    success: '#4cb878',
    info: '#7da2f0',
    successSubtle: '#0d2b1c',
    warningSubtle: '#30230b',
    infoSubtle: '#19233c',
    destructiveSubtle: '#3a1913',
    chart: ['#d95926', '#199e70', '#c98500', '#d55181', '#9085e9'],
  },
}

type Rgb = readonly [number, number, number]

const HEX = /^#([0-9a-f]{6})$/i

function parseHex(color: string): Rgb | null {
  const match = HEX.exec(color.trim())
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

const toHex = (rgb: Rgb): string =>
  `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const scaled = channel / 255
    return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: string, b: string): number | null {
  const first = parseHex(a)
  const second = parseHex(b)
  if (!first || !second) return null
  const [high, low] = [luminance(first), luminance(second)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

const GRAPHIC_CONTRAST = 3
const MIX_STEPS = 20

export function graphicColorOn(color: string, background: string): string {
  const ink = parseHex(color)
  const paper = parseHex(background)
  if (!ink || !paper) return color
  const ratio = (rgb: Rgb): number => contrastRatio(toHex(rgb), toHex(paper)) ?? 0
  if (ratio(ink) >= GRAPHIC_CONTRAST) return color
  const target = ratio([255, 255, 255]) >= ratio([0, 0, 0]) ? 255 : 0
  let mixed: Rgb = ink
  for (let step = 1; step <= MIX_STEPS && ratio(mixed) < GRAPHIC_CONTRAST; step += 1) {
    const toward = (channel: number): number =>
      Math.round(channel + ((target - channel) * step) / MIX_STEPS)
    mixed = [toward(ink[0]), toward(ink[1]), toward(ink[2])]
  }
  return toHex(mixed)
}

const ON_DARK = '#ffffff'
const ON_LIGHT = '#0f0e0d'

const TEXT_CONTRAST = 4.5
const PURE_BLACK = '#000000'

export function readableOn(fill: string): string {
  const light = contrastRatio(ON_DARK, fill)
  const dark = contrastRatio(ON_LIGHT, fill)
  if (light === null || dark === null) return ON_DARK
  const preferred = light >= dark ? ON_DARK : ON_LIGHT
  if (Math.max(light, dark) >= TEXT_CONTRAST) return preferred
  const black = contrastRatio(PURE_BLACK, fill) ?? 0
  return black > light ? PURE_BLACK : ON_DARK
}

export const HTML_VIEW_THEME_VARIABLES = [
  '--background',
  '--foreground',
  '--muted',
  '--muted-foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--secondary',
  '--secondary-foreground',
  '--border',
  '--input',
  '--ring',
  '--primary',
  '--primary-foreground',
  '--accent',
  '--accent-foreground',
  '--destructive',
  '--destructive-foreground',
  '--warning',
  '--warning-foreground',
  '--success',
  '--success-foreground',
  '--info',
  '--info-foreground',
  '--success-subtle',
  '--warning-subtle',
  '--info-subtle',
  '--destructive-subtle',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
  '--chart-6',
  '--radius',
  '--font-sans',
  '--font-mono',
] as const

export type HtmlViewThemeVariable = (typeof HTML_VIEW_THEME_VARIABLES)[number]

export function htmlViewTheme(
  colors: HtmlViewColors,
  appearance: HtmlViewAppearance,
  fonts: HtmlViewFonts = HTML_VIEW_FONTS
): HtmlViewTheme {
  const accent = graphicColorOn(colors.graphic, colors.background)
  const variables: Record<HtmlViewThemeVariable, string> = {
    '--background': colors.background,
    '--foreground': colors.foreground,
    '--muted': colors.muted,
    '--muted-foreground': colors.mutedForeground,
    '--card': colors.card,
    '--card-foreground': colors.foreground,
    '--popover': colors.popover,
    '--popover-foreground': colors.foreground,
    '--secondary': colors.secondary,
    '--secondary-foreground': colors.foreground,
    '--border': colors.border,
    '--input': colors.input,
    '--ring': colors.ring,
    '--primary': colors.primary,
    '--primary-foreground': colors.primaryForeground,
    '--accent': accent,
    '--accent-foreground': readableOn(accent),
    '--destructive': colors.destructive,
    '--destructive-foreground': readableOn(colors.destructive),
    '--warning': colors.warning,
    '--warning-foreground': readableOn(colors.warning),
    '--success': colors.success,
    '--success-foreground': readableOn(colors.success),
    '--info': colors.info,
    '--info-foreground': readableOn(colors.info),
    '--success-subtle': colors.successSubtle,
    '--warning-subtle': colors.warningSubtle,
    '--info-subtle': colors.infoSubtle,
    '--destructive-subtle': colors.destructiveSubtle,
    '--chart-1': accent,
    '--chart-2': graphicColorOn(colors.chart[0], colors.background),
    '--chart-3': graphicColorOn(colors.chart[1], colors.background),
    '--chart-4': graphicColorOn(colors.chart[2], colors.background),
    '--chart-5': graphicColorOn(colors.chart[3], colors.background),
    '--chart-6': graphicColorOn(colors.chart[4], colors.background),
    '--radius': HTML_VIEW_RADIUS,
    '--font-sans': fonts.sans,
    '--font-mono': fonts.mono,
  }
  return { appearance, variables }
}

export const HTML_VIEW_DEFAULT_THEMES: Readonly<Record<HtmlViewAppearance, HtmlViewTheme>> = {
  light: htmlViewTheme(HTML_VIEW_DEFAULT_COLORS.light, 'light'),
  dark: htmlViewTheme(HTML_VIEW_DEFAULT_COLORS.dark, 'dark'),
}
