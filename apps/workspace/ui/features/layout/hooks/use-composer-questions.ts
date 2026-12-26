import type { RefObject } from 'react'
import type { OpenQuestions } from '@/features/chat/agent-questions'

interface ComposerQuestionsInput {
  questions: OpenQuestions | null
  message: string
  /** Whatever waits to be sent was built from the answers as they were. */
  dropWaiting: () => void
  sendReply: (reply: string) => void
  /** Leaves a run's question open, where skipping would let the run assume the answer. */
  answerLater?: (() => void) | null
  textareaRef: RefObject<HTMLTextAreaElement | null>
}

/** Steps through the agent's questions, whose own words the field holds in place of the chat's draft. */
export function useComposerQuestions({ questions, message, dropWaiting, sendReply, answerLater = null, textareaRef }: ComposerQuestionsInput) {
  const take = (step: () => string | null | void): void => {
    dropWaiting()
    const reply = step()
    if (typeof reply !== 'string') return
    textareaRef.current?.focus()
    sendReply(reply)
  }
  return {
    canSend: questions ? questions.isAnswered : message.trim() !== '',
    questionPanel: questions && {
      questions,
      onPick: (option: string) => take(() => questions.pick(option)),
      onGoTo: (index: number) => take(() => questions.goTo(index)),
      waitingRun: answerLater !== null,
      onSkip: answerLater ?? (() => take(questions.skip)),
      onSkipRest: questions.total > 1 && !answerLater ? () => take(questions.skipRest) : undefined,
    },
  }
}
