import { useEffect, type ReactNode } from 'react'
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { createRoot } from 'react-dom/client'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { CHAT_COLUMN } from '@/components/ui/thread-column'
import type { ChatMessage } from '@/features/chat/types'
import { useChatStore } from '@/features/chat/store'
import { InputArea } from '@/features/layout/components/InputArea'
import { I18nProvider } from '@/i18n'
import { AppConfigProvider } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'

const now = new Date('2026-12-23T18:03:00Z')
const message = {
  id: 'm1',
  role: 'assistant',
  content: '',
  timestamp: now,
  messageType: 'prompt',
  promptId: 'p1',
  promptQuestions: [{ header: 'Ziel', question: 'Auf welcher Seite soll ich „Beispiel“ ablegen?', options: [] }],
} as ChatMessage

function AskedQuestion(): ReactNode {
  const hasHydrated = useChatStore((state) => state.hasHydrated)
  useEffect(() => {
    if (!hasHydrated) return
    useChatStore.setState({
      currentUserId: NO_SIGN_IN_USER_ID,
      currentConversation: {
        id: 'c1',
        userId: NO_SIGN_IN_USER_ID,
        projectId: 'p1',
        title: 'Ablage',
        messages: [message],
        createdAt: now,
        updatedAt: now,
      },
    })
  }, [hasHydrated])
  return <InputArea isAuthenticated connectionMode="sse" canCollaborate />
}

const router = { push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {}, back: () => {}, forward: () => {} } as unknown as AppRouterInstance

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <I18nProvider initialLocale="de">
      <AuthKitProvider initialAuth={{ user: null }} onSessionExpired={false}>
        <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv({}) }}>
          <main className={CHAT_COLUMN}>
            <AppRouterContext.Provider value={router}>
              <AskedQuestion />
            </AppRouterContext.Provider>
          </main>
        </AppConfigProvider>
      </AuthKitProvider>
    </I18nProvider>,
  )
