import { useIsCurrentSessionBusy } from '@/features/chat'
import type { OpenQuestions } from '@/features/chat/agent-questions'
import { useChatStore } from '@/features/chat/store'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { researchCopy } from '@/i18n/namespaces/research'

const PALETTE_QUERY = '(max-width: 21rem)'

export interface ComposerStanding {
  placeholder?: string
  needsSignIn: boolean
  canWrite: boolean
  answering: OpenQuestions | null
  isResponseMode: boolean
  showStop: boolean
  steering: boolean
  typingAhead: boolean
  hasProject: boolean
}

/** What the empty message field says: while it is open, and while it rests as one line under an answer. */
export function useComposerPlaceholder(now: ComposerStanding): { open: string; resting: string } {
  const t = useTranslations(researchCopy)
  const tChat = useTranslations(chatCopy)
  const isPalette = useMediaQuery(PALETTE_QUERY)
  const isBusy = useIsCurrentSessionBusy()
  const hasSubject = useChatStore((state) => Boolean(state.composerSubject))
  const wording = (): string => {
    if (now.needsSignIn) return t('inputArea.signInToStart')
    if (now.answering) return tChat(now.answering.asked.options.length > 0 ? 'agentPrompt.questions.own' : 'agentPrompt.questions.free')
    if (now.isResponseMode) return t('inputArea.typeResponse')
    if (now.steering) return t('inputArea.steer')
    if (now.typingAhead) return t('inputArea.typeAhead')
    if (isBusy) return t('inputArea.pleaseWait')
    if (hasSubject) return tChat('composer.placeholderSubject')
    return now.placeholder ?? tChat(now.hasProject && !isPalette ? 'composer.placeholder' : 'composer.placeholderPersonal')
  }
  const open = wording()
  return { open, resting: now.showStop || !now.canWrite || now.answering || now.isResponseMode ? open : tChat('composer.placeholderResting') }
}
