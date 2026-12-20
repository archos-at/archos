import type { HtmlViewAppearance } from '@/lib/html-views/protocol'
import { HTML_VIEW_DEFAULT_COLORS, type HtmlViewColors } from '@/lib/html-views/theme'

type ColorRole = Exclude<keyof HtmlViewColors, 'chart'>

const ROLE_TOKENS: Readonly<Record<ColorRole, string>> = {
  background: '--background',
  foreground: '--foreground',
  muted: '--muted',
  mutedForeground: '--muted-foreground',
  card: '--card',
  popover: '--popover',
  secondary: '--secondary',
  border: '--border',
  input: '--input',
  ring: '--ring',
  primary: '--primary',
  primaryForeground: '--primary-foreground',
  graphic: '--data-series-1',
  destructive: '--signal-error',
  warning: '--source-office-text',
  success: '--source-project-text',
  info: '--source-law-text',
  successSubtle: '--background-color-feedback-success-subtle',
  warningSubtle: '--background-color-feedback-warning-subtle',
  infoSubtle: '--background-color-feedback-info-subtle',
  destructiveSubtle: '--background-color-feedback-danger-subtle',
}

const CHART_TOKENS = ['--data-series-2', '--data-series-3', '--data-series-4', '--data-series-5', '--data-series-7'] as const

const SENTINELS = ['#010203', '#040506'] as const

function assignFill(context: CanvasRenderingContext2D, value: string): boolean {
  for (const sentinel of SENTINELS) {
    context.fillStyle = sentinel
    context.fillStyle = value
    if (context.fillStyle !== sentinel) return true
  }
  return false
}

function toHex(context: CanvasRenderingContext2D, value: string, over: string | null): string | null {
  if (!value) return null
  context.clearRect(0, 0, 1, 1)
  if (over) {
    if (!assignFill(context, over)) return null
    context.fillRect(0, 0, 1, 1)
  }
  if (!assignFill(context, value)) return null
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

export function readAppColors(appearance: HtmlViewAppearance, scope?: Element): HtmlViewColors {
  const fallback = HTML_VIEW_DEFAULT_COLORS[appearance]
  if (typeof document === 'undefined') return fallback
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  let context: CanvasRenderingContext2D | null = null
  try {
    context = canvas.getContext('2d', { willReadFrequently: true })
  } catch {
    return fallback
  }
  if (!context) return fallback
  const computed = window.getComputedStyle(scope ?? document.documentElement)
  const token = (name: string): string => computed.getPropertyValue(name).trim()
  const background = toHex(context, token(ROLE_TOKENS.background), null)
  if (!background) return fallback
  const colors: Record<ColorRole, string> = { ...fallback, background }
  for (const [role, name] of Object.entries(ROLE_TOKENS) as [ColorRole, string][]) {
    if (role === 'background') continue
    colors[role] = toHex(context, token(name), background) ?? fallback[role]
  }
  const chart = CHART_TOKENS.map((name, index) => toHex(context, token(name), background) ?? fallback.chart[index])
  return { ...colors, chart: [chart[0], chart[1], chart[2], chart[3], chart[4]] }
}
