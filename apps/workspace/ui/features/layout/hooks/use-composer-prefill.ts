import { useEffect, type RefObject } from 'react'
import { useChatStore } from '@/features/chat/store'
import type { useComposerMentions } from './use-composer-mentions'

interface ComposerPrefillInput {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  currentSessionId: string | undefined
  disabled: boolean
  message: string
  setMessage: (text: string) => void
  setMentions: ReturnType<typeof useComposerMentions>['setMentions']
}

export function useComposerPrefill({
  textareaRef,
  currentSessionId,
  disabled,
  message,
  setMessage,
  setMentions,
}: ComposerPrefillInput): void {
  const composerPrefill = useChatStore((state) => state.composerPrefill)
  const consumeComposerPrefill = useChatStore((state) => state.consumeComposerPrefill)
  const getComposerDraft = useChatStore((state) => state.getComposerDraft)
  const setComposerDraft = useChatStore((state) => state.setComposerDraft)

  useEffect(() => {
    if (composerPrefill === null || composerPrefill.send || disabled) return
    const existingDraft = currentSessionId ? getComposerDraft(currentSessionId) : ''
    const composerHasText = message.trim().length > 0 || existingDraft.trim().length > 0
    if (composerHasText && !composerPrefill.replace) {
      consumeComposerPrefill()
      return
    }
    const prefill = consumeComposerPrefill()
    if (prefill === null) return
    setMessage(prefill.text)
    if (prefill.mentions && prefill.mentions.length > 0) setMentions(prefill.mentions)
    else if (prefill.replace) setMentions([])
    if (currentSessionId) setComposerDraft(currentSessionId, prefill.text)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      const end = el.value.length
      el.setSelectionRange(end, end)
    })
  }, [
    composerPrefill,
    consumeComposerPrefill,
    disabled,
    currentSessionId,
    getComposerDraft,
    setComposerDraft,
    message,
    setMessage,
    setMentions,
    textareaRef,
  ])
}
