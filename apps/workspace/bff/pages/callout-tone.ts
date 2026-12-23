import { CALLOUT_DIRECTIVE, type CalloutTone } from '@/lib/text/page-directives'
import { EMOJI, isPageIcon } from './page-icon'

const EMOJI_TONES: Readonly<Record<CalloutTone, readonly string[]>> = {
  tip: ['💡', '✅', '✔', '👍', '🌟', '⭐', '✨'],
  warning: ['⚠', '🚧', '🛑', '⛔', '🚫', '🔥'],
  important: ['❗', '‼', '❕', '🚨', '📢', '📣', '🔴'],
  note: ['ℹ', '📝', '📌', '🗒', '📎', '👉', '➡', '💬', '❓', '❔'],
}

const ICON_TONES: Readonly<Record<CalloutTone, readonly string[]>> = {
  tip: ['light-bulb', 'lightbulb', 'checkmark', 'check', 'star', 'token'],
  warning: ['warning', 'fire', 'cross', 'no', 'stop', 'construction'],
  important: ['exclamation-mark', 'important', 'alert', 'megaphone', 'siren'],
  note: ['info', 'info-alternate', 'pin', 'bookmark', 'chat', 'question-mark', 'help'],
}

const COLOR_TONES: Readonly<Record<string, CalloutTone>> = { green: 'tip', yellow: 'warning', orange: 'warning', red: 'important' }

const LEADING_EMOJI = new RegExp(`^\\s*(${EMOJI})[ \\t]*`, 'u')
const LEADING_ICON = /^\s*!\[[^\]\n]*\]\(<?https?:\/\/(?:www\.)?notion\.so\/icons\/([a-z-]+)(?:_[a-z]+)?\.svg[^)\n]*\)[ \t]*/i

const toneIn = (tones: Readonly<Record<CalloutTone, readonly string[]>>, value: string): CalloutTone | null =>
  (Object.entries(tones) as [CalloutTone, readonly string[]][]).find(([, values]) => values.includes(value))?.[0] ?? null

export interface CalloutHead {
  readonly tone: CalloutTone
  readonly icon: string | null
  readonly rest: string
}

/** What stands first in the text is its sign: an emoji comes along, a drawn icon of the other tool only says the tone. */
export function calloutHead(text: string, color = ''): CalloutHead {
  const byColor = COLOR_TONES[color.replace(/_(?:bg|background)$/, '')] ?? 'note'
  const drawn = LEADING_ICON.exec(text)
  if (drawn) return { tone: toneIn(ICON_TONES, (drawn[1] as string).replace(/-$/, '')) ?? byColor, icon: null, rest: text.slice(drawn[0].length) }
  const [sign = '', icon = ''] = LEADING_EMOJI.exec(text) ?? []
  if (!isPageIcon(icon)) return { tone: byColor, icon: null, rest: text }
  return { tone: toneIn(EMOJI_TONES, icon.replace(/\uFE0F/g, '')) ?? byColor, icon, rest: text.slice(sign.length) }
}

export const calloutOpening = ({ tone, icon }: Pick<CalloutHead, 'tone' | 'icon'>): string =>
  `${CALLOUT_DIRECTIVE}{tone="${tone}"${icon ? ` icon="${icon}"` : ''}}`
