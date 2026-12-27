'use client'

import { useEffect, useState } from 'react'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { CHAT_COLUMN } from '@/components/ui/thread-column'
import type { ChatMessage } from '@/features/chat/types'
import { useChatStore } from '@/features/chat/store'
import { InputArea } from '@/features/layout/components'
import { useLayoutStore } from '@/features/layout/store'
import type { StoredQuestion } from '@/lib/conversations/message-prompt'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { publishThreadRole } from '@/shared/collaboration/thread-sharing'

const CONFIG: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv() }
const CONVERSATION_ID = 'dev-composer-question'

const FREE: StoredQuestion = {
  header: 'Notion-Ziel',
  question: 'Können Sie mir den Link zu einer Seite im „Example Workspace“ schicken, auf der ich „test Friends“ ablegen soll?',
  options: [],
}
const PICK: StoredQuestion = {
  header: 'Ablage',
  question: 'Wo soll die Seite liegen?',
  options: [
    { label: 'Projekte', description: 'Neben den laufenden Projekten', recommended: true },
    { label: 'Privat', description: 'Nur für Sie sichtbar' },
  ],
}
const SEVERAL: StoredQuestion = {
  question: 'Was soll auf der Seite stehen?',
  options: [{ label: 'Eine Tabelle' }, { label: 'Eine Liste' }, { label: 'Ein leerer Text' }],
  multiSelect: true,
}

const ASKED: Readonly<Record<string, StoredQuestion[]>> = { free: [FREE], pick: [PICK], several: [PICK, SEVERAL, FREE] }

export default function ComposerQuestionPage() {
  const hasHydrated = useChatStore((state) => state.hasHydrated)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!hasHydrated) return
    const view = new URLSearchParams(window.location.search).get('view') ?? 'free'
    const now = new Date('2026-12-23T18:03:00Z')
    const message = {
      id: 'm1',
      role: 'assistant',
      content: '',
      timestamp: now,
      messageType: 'prompt',
      promptId: `dev-${view}`,
      promptQuestions: ASKED[view],
    } as ChatMessage
    useChatStore.setState({
      currentUserId: NO_SIGN_IN_USER_ID,
      currentConversation: {
        id: CONVERSATION_ID,
        userId: NO_SIGN_IN_USER_ID,
        projectId: 'dev',
        title: 'Notion',
        messages: view === 'none' ? [] : [message],
        createdAt: now,
        updatedAt: now,
      },
    })
    publishThreadRole(CONVERSATION_ID, 'owner')
    useLayoutStore.setState({ knowledgeLayerAvailable: true })
    setReady(true)
  }, [hasHydrated])

  return (
    <AppConfigProvider config={CONFIG}>
      <main className={`bg-background flex min-h-dvh flex-col justify-end ${CHAT_COLUMN}`} data-testid="composer-question-preview">
        {ready && <InputArea isAuthenticated connectionMode="sse" canCollaborate />}
      </main>
    </AppConfigProvider>
  )
}
