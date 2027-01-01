import { useEffect, type RefObject } from 'react'
import { toast } from 'sonner'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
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
  const t = useTranslations(chatCopy)
  const composerPrefill = useChatStore((state) => state.composerPrefill)
  const consumeComposerPrefill = useChatStore((state) => state.consumeComposerPrefill)
  const getComposerDraft = useChatStore((state) => state.getComposerDraft)
  const setComposerDraft = useChatStore((state) => state.setComposerDraft)

  useEffect(() => {
    if (composerPrefill === null || composerPrefill.send) return
    const { returnedTo } = composerPrefill
    if (returnedTo !== undefined && returnedTo !== currentSessionId) return void consumeComposerPrefill()
    if (disabled) return
    const existingDraft = currentSessionId ? getComposerDraft(currentSessionId) : ''
    const composerHasText = message.trim().length > 0 || existingDraft.trim().length > 0
    if (composerHasText && !composerPrefill.replace) {
      const refused = consumeComposerPrefill()
      if (refused === null || refused.text.trim() === (message.trim() || existingDraft.trim())) return
      toast(t('draftKept.title'), {
        description: t('draftKept.description', { text: refused.text }),
        action: {
          label: t('viewAsk.replace'),
          onClick: () => {
            const { currentConversation, replaceComposerText } = useChatStore.getState()
            if (currentConversation?.id === currentSessionId) replaceComposerText(refused.text, refused.mentions)
          },
        },
      })
      return
    }
    const prefill = consumeComposerPrefill()
    if (prefill === null) return
    setMessage(prefill.text)
    if (prefill.mentions && prefill.mentions.length > 0) setMentions(prefill.mentions)
    else if (prefill.replace) setMentions([])
    if (currentSessionId) setComposerDraft(currentSessionId, prefill.text)
    if (returnedTo !== undefined && !prefill.byPress) return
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
    t,
    textareaRef,
  ])
}
