'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { HtmlViewAskProvider } from '@/features/html-views/view-host'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useChatStore } from './store'

export function ViewAskProvider({
  conversationId,
  children,
}: {
  conversationId: string | null | undefined
  children: ReactNode
}) {
  const t = useTranslations(chatCopy)
  const [proposed, setProposed] = useState<string | null>(null)

  const ask = useCallback(
    (text: string): boolean => {
      const state = useChatStore.getState()
      if (!conversationId || state.currentConversation?.id !== conversationId) return false
      const draft = state.getComposerDraft(conversationId).trim()
      if (draft === '') state.setComposerPrefill(text)
      else if (draft === text) state.replaceComposerText(text)
      else setProposed(text)
      return true
    },
    [conversationId]
  )

  return (
    <HtmlViewAskProvider value={ask}>
      {children}
      <ConfirmDialog
        open={proposed !== null}
        onOpenChange={(open) => !open && setProposed(null)}
        title={t('viewAsk.replaceTitle')}
        description={t('viewAsk.replaceDescription', { text: proposed ?? '' })}
        confirmLabel={t('viewAsk.replace')}
        cancelLabel={t('viewAsk.keep')}
        tone="default"
        confirmTestId="view-ask-replace"
        onCloseAutoFocus={(event) => event.preventDefault()}
        onConfirm={() => {
          if (proposed !== null) useChatStore.getState().replaceComposerText(proposed)
        }}
      />
    </HtmlViewAskProvider>
  )
}
