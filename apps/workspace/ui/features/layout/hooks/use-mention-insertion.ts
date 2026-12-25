import { useCallback, type RefObject } from 'react'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { insertMention } from '@/lib/mentions/mention-text'
import type { MentionCandidate } from '@/lib/mentions/types'
import type { useComposerMentions } from './use-composer-mentions'

type Mentions = ReturnType<typeof useComposerMentions>

interface MentionInsertionInput
  extends Pick<Mentions, 'mentions' | 'setMentions' | 'mentionQuery' | 'setMentionQuery' | 'setMentionDismissed'> {
  message: string
  handleValueChange: (value: string, caret: number) => void
  canMention: boolean
  textareaRef: RefObject<HTMLTextAreaElement | null>
  pendingCaretRef: RefObject<number | null>
}

export function useMentionInsertion({
  mentions,
  setMentions,
  mentionQuery,
  setMentionQuery,
  setMentionDismissed,
  message,
  handleValueChange,
  canMention,
  textareaRef,
  pendingCaretRef,
}: MentionInsertionInput) {
  const tCollab = useTranslations(collaborationCopy)

  const handleMentionSomeone = useCallback(() => {
    if (!canMention) return
    const el = textareaRef.current
    const base = message.length > 0 && !message.endsWith(' ') ? `${message} ` : message
    const next = `${base}@`
    handleValueChange(next, next.length)
    setMentionDismissed(false)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(next.length, next.length)
    })
  }, [message, handleValueChange, canMention, setMentionDismissed, textareaRef])

  const handleMentionSelect = useCallback(
    (candidate: MentionCandidate) => {
      const range = mentionQuery
      if (!range) return
      const display = candidate.isAgent
        ? tCollab('mentions.picker.agentName')
        : candidate.person.name
      const { text, caret } = insertMention(message, range, display)

      pendingCaretRef.current = caret
      handleValueChange(text, caret)
      setMentions([...mentions, { targetId: candidate.targetId, display }])
      setMentionQuery(null)
      setMentionDismissed(false)
    },
    [handleValueChange, message, mentions, setMentions, mentionQuery, setMentionQuery, setMentionDismissed, pendingCaretRef, tCollab]
  )

  return { handleMentionSomeone, handleMentionSelect }
}
