import type { ChatMessage } from '@/features/chat/types'
import type { ThinkingEnding } from '@/features/chat/components/ChatThinking'
import type { TurnView } from '@/lib/turns/turn-fold'
import type { CSSProperties } from 'react'
import type { Transition } from 'motion/react'
import { motionInstant, motionSheetEnter, motionSnap } from '@/components/motion'

const GIST_MAX_CHARS = 120

const ENDS_ABBREVIATED =
  /(?:(?:^|[\s(])(?:\d{1,2}|Abb|Abs|Anh|Anm|Art|Bsp|bspw|bzgl|bzw|ca|Dipl|Dr|evtl|exkl|gem|ggf|Hr|incl|Ing|inkl|Kap|lit|lt|Mag|max|min|mind|Nr|Pkt|sog|St|Tab|vgl|Ziff|zzgl)|(?:^|[^\d\s]\s|[(.])\p{L})\.$/iu

const firstSentence = (text: string): string => {
  for (const { index } of text.matchAll(/[.!?](?=\s|$)/g)) {
    const sentence = text.slice(0, index + 1)
    const runsOn = /^\s[\p{Ll}\d]/u.test(text.slice(index + 1)) || ENDS_ABBREVIATED.test(sentence)
    if (text[index] !== '.' || !runsOn) return sentence
  }
  return text
}

export const answerGist = (answer: ChatMessage): string => {
  const verdict = answer.answerMeta?.verdict
  if (verdict) return `${verdict.subject}: ${verdict.value}`
  const plain = answer.content
    .replace(/\[\d+\]/g, '')
    .replace(/[#*_`>|~]+/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const sentence = firstSentence(plain)
  if (sentence.length <= GIST_MAX_CHARS) return sentence
  const cut = sentence.slice(0, GIST_MAX_CHARS)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 0)) || cut}…`
}

const REFUSAL_CODES: ReadonlySet<string> = new Set(['research.queue_full', 'budget.exhausted'])

export const turnEnding = (
  view: TurnView | undefined,
  turnMessages: ChatMessage[],
  failed: boolean
): ThinkingEnding | undefined => {
  if (turnMessages.some((m) => m.runLedger)) return 'handed_off'
  const refusedByBanner = turnMessages.some(
    (m) => m.messageType === 'error' && REFUSAL_CODES.has(m.errorData?.errorCode ?? '')
  )
  if (view?.outcome === 'refused' || refusedByBanner) return 'refused'
  return failed ? 'failed' : undefined
}

export const RECONNECTED_NOTE_MS = 2400

export const NO_MESSAGES: ChatMessage[] = []

export const ROW_GAP_PX = 16

const COMPOSER_FALLBACK_PX = 176
const LIST_END_GAP_PX = 24
export const LIST_END = 'var(--list-end)'
export const LIST_END_RESERVE = {
  ['--list-end' as string]: `calc(var(--composer-h, ${COMPOSER_FALLBACK_PX}px) + ${LIST_END_GAP_PX}px)`,
  scrollPaddingBottom: LIST_END,
} as CSSProperties
export const UNSEEN_SLACK_PX = 24
export const READER_SCROLL_MS = 300
export const GESTURE_SETTLE_MS = 150
export const RETRY_ANCHOR_WINDOW_MS = 1000

export const layoutTop = (el: HTMLElement): number => {
  const top = el.getBoundingClientRect().top
  const transform = getComputedStyle(el).transform
  if (!transform || transform === 'none' || typeof DOMMatrixReadOnly === 'undefined') return top
  try {
    return top - new DOMMatrixReadOnly(transform).m42
  } catch {
    return top
  }
}

/** How much of the list's foot the floating composer, and whatever bar stands above it, covers. */
export const coveredAtFoot = (container: HTMLElement): number => {
  const composer = Number.parseFloat(getComputedStyle(container).getPropertyValue('--composer-h'))
  return (Number.isFinite(composer) ? composer : COMPOSER_FALLBACK_PX) + LIST_END_GAP_PX
}

export const visibleBottom = (container: HTMLElement): number => container.getBoundingClientRect().bottom - coveredAtFoot(container)

const PRESSED = 'button, a, [role="button"], [data-pinned]'

/** Whether the way to the latest message lies over something else to press. */
export const liesOverControl = (arrow: HTMLElement | null, container: HTMLElement): boolean => {
  if (!arrow || !document.elementsFromPoint) return false
  const { left, right, top, bottom } = arrow.getBoundingClientRect()
  return [left, (left + right) / 2, right].some((x) =>
    [top, (top + bottom) / 2, bottom].some((y) =>
      document.elementsFromPoint(x, y).some((element) => container.contains(element) && !arrow.contains(element) && element.closest(PRESSED) !== null)
    )
  )
}

export const welcomeEntrance = ({
  readerActed,
  reducedMotion,
}: {
  readerActed: boolean
  reducedMotion: boolean
}): { initial: { opacity: number; y?: number }; transition: Transition } => {
  if (reducedMotion) return { initial: { opacity: 0 }, transition: motionInstant }
  if (readerActed) return { initial: { opacity: 0, y: 16 }, transition: motionSheetEnter }
  return { initial: { opacity: 0 }, transition: motionSnap }
}
