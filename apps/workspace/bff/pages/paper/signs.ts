import type { CalloutTone } from '@/lib/text/page-directives'
import { INK } from './look'

const SIDE = 24
/** Free above the sign: a picture centred on a line of text then sits at the height of its letters. */
const HEADROOM = 9

/** How tall a sign is for its width. */
export const SIGN_HEIGHT = (SIDE + HEADROOM) / SIDE

const drawn = (strokes: string, ink: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${4 * SIDE}" height="${4 * (SIDE + HEADROOM)}" viewBox="0 ${-HEADROOM} ${SIDE} ${SIDE + HEADROOM}" fill="none" stroke="#${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${strokes}</svg>`

const path = (...lines: readonly string[]): string => lines.map((line) => `<path d="${line}"/>`).join('')

const TONES: Readonly<Record<CalloutTone, string>> = {
  note: drawn(`<circle cx="12" cy="12" r="10"/>${path('M12 16v-4', 'M12 8h.01')}`, INK.muted),
  tip: drawn(path('M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5', 'M9 18h6', 'M10 22h4'), INK.tip),
  warning: drawn(path('m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'), INK.warning),
  important: drawn(
    path('M11 6a13 13 0 0 0 8.4-2.8A1 1 0 0 1 21 4v12a1 1 0 0 1-1.6.8A13 13 0 0 0 11 14H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z', 'M6 14a12 12 0 0 0 2.4 7.2 2 2 0 0 0 3.2-2.4A8 8 0 0 1 10 14', 'M8 6v8'),
    INK.important,
  ),
}

export const toneSign = (tone: CalloutTone): string => TONES[tone]

export const SIGNS = {
  page: drawn(`<rect width="16" height="20" x="4" y="2" rx="2"/>${path('M2 6h4', 'M2 10h4', 'M2 14h4', 'M2 18h4', 'M9.5 8h5', 'M9.5 12H16', 'M9.5 16H14')}`, INK.muted),
  file: drawn(path('M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M10 9H8', 'M16 13H8', 'M16 17H8'), INK.muted),
  awaited: drawn(path('M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z', 'M14 2v5a1 1 0 0 0 1 1h5', 'M12 12v6', 'm15 15-3-3-3 3'), INK.muted),
  open: drawn(path('m6 9 6 6 6-6'), INK.muted),
  point: drawn('<circle cx="12" cy="12" r="1"/><circle cx="12" cy="12" r="10"/>', INK.muted),
  unticked: drawn('<rect width="20" height="20" x="2" y="2" rx="4" stroke-width="1.5"/>', INK.edge),
  ticked: drawn(`<rect width="21" height="21" x="1.5" y="1.5" rx="4" fill="#${INK.text}" stroke="none"/><path d="m7 12.5 3.5 3.5 6.5-7.5" stroke="#FFFFFF"/>`, INK.text),
} as const
