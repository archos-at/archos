import type { CalloutTone } from '../../pages/lib/page-elements'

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

const LEADING_EMOJI = /^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)[ \t]*/u
const LEADING_ICON = /^\s*!\[[^\]\n]*\]\(<?https?:\/\/(?:www\.)?notion\.so\/icons\/([a-z-]+)(?:_[a-z]+)?\.svg[^)\n]*\)[ \t]*/i

const toneIn = (tones: Readonly<Record<CalloutTone, readonly string[]>>, value: string): CalloutTone | null =>
  (Object.entries(tones) as [CalloutTone, readonly string[]][]).find(([, values]) => values.includes(value))?.[0] ?? null

export interface CalloutHead {
  readonly tone: CalloutTone
  readonly rest: string
}

/** An icon that says no tone of its own stays in the text, unless it is a picture on someone else's server. */
export function calloutHead(text: string): CalloutHead {
  const icon = LEADING_ICON.exec(text)
  if (icon) return { tone: toneIn(ICON_TONES, (icon[1] as string).replace(/-$/, '')) ?? 'note', rest: text.slice(icon[0].length) }
  const emoji = LEADING_EMOJI.exec(text)
  const tone = emoji ? toneIn(EMOJI_TONES, (emoji[1] as string).replace(/\uFE0F/g, '')) : null
  return emoji && tone ? { tone, rest: text.slice(emoji[0].length) } : { tone: 'note', rest: text }
}
