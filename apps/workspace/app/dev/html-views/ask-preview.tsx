'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { useEffect } from 'react'
import { ViewDraftCard } from '@/features/cards/components/ViewDraftCard'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { ViewAskProvider } from '@/features/chat/view-ask'
import { InputArea } from '@/features/layout/components'
import { CHAT_COLUMN } from '@/components/ui/thread-column'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider, type AppConfig } from '@/shared/context'

const CONFIG: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv() }

export function AskPreview({ conversationId, frame }: { conversationId: string; frame: string }) {
  const src = `${frame}?fixture=asks`
  const hasHydrated = useChatStore((state) => state.hasHydrated)
  useEffect(() => {
    if (!hasHydrated) return
    useChatStore.setState({
      currentUserId: NO_SIGN_IN_USER_ID,
      currentConversation: { id: conversationId, userId: NO_SIGN_IN_USER_ID, projectId: 'proj-demo', messages: [] } as unknown as Conversation,
    })
  }, [hasHydrated, conversationId])
  return (
    <AppConfigProvider config={CONFIG}>
      <div className={`flex flex-col gap-4 ${CHAT_COLUMN}`} data-testid="html-views-ask">
        <ViewAskProvider conversationId={conversationId}>
          <ViewDraftCard
            title="Geschoss wählen"
            path="/drafts/geschoss-fragen.html"
            version={1}
            urls={{ view: src, download: `${src}&download=1`, rendition: frame }}
          />
        </ViewAskProvider>
        <InputArea isAuthenticated connectionMode="sse" />
      </div>
    </AppConfigProvider>
  )
}
