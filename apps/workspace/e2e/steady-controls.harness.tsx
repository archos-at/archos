import { useEffect, useState, type ReactNode } from 'react'
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { createRoot } from 'react-dom/client'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { CHAT_COLUMN } from '@/components/ui/thread-column'
import { AgentResponse } from '@/features/chat/components/AgentResponse'
import { markConversationOnServer } from '@/features/chat/conversation-on-server'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { ChatToolbar } from '@/features/layout/components/ChatToolbar'
import { ProjectIntakeWizard } from '@/features/projects/components/project-intake-wizard'
import { I18nProvider } from '@/i18n'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'

const now = new Date('2026-12-24T09:00:00Z')
const CHAT = 'c1'
const QUESTION: ChatMessage = { id: 'q1', role: 'user', messageType: 'user', content: 'How wide is the escape route?', timestamp: now }
const nowhere = (): void => {}
const router: AppRouterInstance = { back: nowhere, forward: nowhere, refresh: nowhere, push: nowhere, replace: nowhere, prefetch: nowhere, experimental_gesturePush: nowhere, bfcacheId: '0' }

function Chat(): ReactNode {
  const hydrated = useChatStore((state) => state.hasHydrated)
  const title = useChatStore((state) => state.currentConversation?.title)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!hydrated) return
    const answer: ChatMessage = { id: 'a1', role: 'assistant', messageType: 'agent_response', content: 'At least 1.20 m.', timestamp: now }
    useChatStore.setState({
      currentUserId: NO_SIGN_IN_USER_ID,
      chatSendFn: nowhere,
      currentConversation: { id: CHAT, userId: NO_SIGN_IN_USER_ID, title: 'Escape routes', messages: [QUESTION, answer], createdAt: now, updatedAt: now },
    })
    markConversationOnServer(CHAT)
    setReady(true)
  }, [hydrated])
  if (!ready) return null
  return (
    <main className={`${CHAT_COLUMN} relative h-dvh`}>
      <ChatToolbar sessionTitle={title} conversationId={CHAT} currentUserId={NO_SIGN_IN_USER_ID} isCollaborationEnabled isChatStarted onDeleteSession={nowhere} />
      <div className="px-4 pt-32">
        <AgentResponse content="At least 1.20 m." messageId="a1" conversationId={CHAT} answerConfidence="high" timestamp={now} />
      </div>
    </main>
  )
}

function Intake(): ReactNode {
  return (
    <main className="flex h-dvh flex-col overflow-y-auto">
      <ProjectIntakeWizard projectId="p1" projectName="Courtyard" definitionOverride={projectIntakeDefinitionV1} />
    </main>
  )
}

const REQUIRED = { A1: 'Courtyard', A2_adr: 'Hofgasse 1', A2_country: 'at', A2_land: 'tyrol', A5: ['new_build'] }
localStorage.setItem('intake-draft-v3-p1', JSON.stringify({ answers: REQUIRED, currentStep: 0 }))

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <I18nProvider initialLocale="en" fixedLocale>
      <AuthKitProvider initialAuth={{ user: null }} onSessionExpired={false}>
        <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv({}) }}>
          <AppRouterContext.Provider value={router}>{location.hash === '#intake' ? <Intake /> : <Chat />}</AppRouterContext.Provider>
        </AppConfigProvider>
      </AuthKitProvider>
    </I18nProvider>,
  )
