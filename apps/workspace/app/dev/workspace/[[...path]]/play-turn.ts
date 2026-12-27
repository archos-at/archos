import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { READ_COUNT, SOURCED_ANSWER, SOURCED_QUESTION, sourcedAnswer, stepsAfter } from '../../_fixtures/sourced-answer'

const READ_EVERY_MS = 420
const WRITE_EVERY_MS = 45
const WORDS_AT_ONCE = 2

const show = (messages: ChatMessage[], isStreaming: boolean): void => {
  useChatStore.setState((state) => ({
    isStreaming,
    currentUserMessageId: SOURCED_QUESTION.id,
    currentConversation: state.currentConversation && { ...state.currentConversation, messages },
  }))
}

export const sourcedTurn = (): ChatMessage[] => [
  { ...SOURCED_QUESTION, thinkingSteps: stepsAfter(READ_COUNT, true) },
  sourcedAnswer(SOURCED_ANSWER, true),
]

/** Plays one answer as a reader sees it come in: what it reads, then its words, then its numbers. */
export function playSourcedTurn(): () => void {
  const words = SOURCED_ANSWER.split(/(?<= )/)
  const timers: ReturnType<typeof setTimeout>[] = []
  let at = 0
  const then = (after: number, run: () => void): void => {
    at += after
    timers.push(setTimeout(run, at))
  }
  const asked = (count: number, done: boolean): ChatMessage => ({ ...SOURCED_QUESTION, timestamp: new Date(), thinkingSteps: stepsAfter(count, done) })
  show([asked(0, false)], true)
  for (let count = 1; count <= READ_COUNT; count += 1) then(READ_EVERY_MS, () => show([asked(count, false)], true))
  then(900, () => show([asked(READ_COUNT, true)], true))
  for (let shown = WORDS_AT_ONCE; shown < words.length; shown += WORDS_AT_ONCE)
    then(WRITE_EVERY_MS, () => show([asked(READ_COUNT, true), sourcedAnswer(words.slice(0, shown).join(''), false)], true))
  then(WRITE_EVERY_MS, () => show([asked(READ_COUNT, true), sourcedAnswer(SOURCED_ANSWER, true)], false))
  return () => timers.forEach(clearTimeout)
}
