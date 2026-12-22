import type { RefObject } from 'react'
import type { OpenQuestions } from '@/features/chat/agent-questions'

interface ComposerQuestionsInput {
  questions: OpenQuestions | null
  message: string
  isUploading: boolean
  write: (text: string) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
}

/** Steps through the agent's questions, with the field holding the own words of the one shown. */
export function useComposerQuestions({ questions, message, isUploading, write, textareaRef }: ComposerQuestionsInput) {
  const show = (own: string | null): void => {
    write(own ?? '')
    if (own === null) textareaRef.current?.focus()
  }
  return {
    canSend: questions ? questions.isAnswered(message) && !isUploading : message.trim() !== '',
    questionPanel: questions && {
      questions,
      onPick: (option: string) => show(questions.pick(option, message)),
      onGoTo: (index: number) => show(questions.goTo(index, message)),
      onSkip: () => show(questions.skip()),
      onSkipRest: () => {
        questions.skipRest(message)
        show(null)
      },
    },
  }
}
