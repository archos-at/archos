/** The page's own ink and measures, in the pixels it has on screen. */
export const INK = {
  text: '0F0E0D',
  muted: '6F706C',
  desk: 'F2F1F0',
  line: 'E7E5E3',
  edge: '8A8784',
  quote: 'B7B7B6',
  tip: '3F7A4E',
  warning: '9A6A12',
  important: 'C14A38',
} as const

export const SHEET = { width: 860, height: 1216, side: 64, top: 40, bottom: 48 } as const

export type Face = 'text' | 'medium' | 'mono' | 'emoji'

export const FACES: Readonly<Record<Face, string>> = {
  text: 'General Sans',
  medium: 'General Sans Medium',
  mono: 'Source Code Pro',
  emoji: 'Noto Color Emoji',
}

export const TEXT = 16
export const SMALL = 14
export const TINY = 12
export const LINE_HEIGHT = 1.625
