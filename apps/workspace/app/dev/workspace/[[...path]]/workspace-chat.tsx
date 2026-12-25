'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { InputArea } from '@/features/layout/components'
import { ChatToolbar } from '@/features/layout/components/ChatToolbar'
import { selectThreadPhase } from '@/features/layout/lib/thread-phase'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { FloatingThread } from '../../_fixtures/floating-thread'

const MESSAGES: ChatMessage[] = [
  {
    id: 'ws-q',
    role: 'user',
    messageType: 'user',
    content: 'Gleich bitte die Raumliste der Einreichung mit der aus der Ausführungsplanung ab. Was hat sich geändert?',
    timestamp: new Date('2026-12-08T09:12:00+01:00'),
  },
  {
    id: 'ws-a',
    role: 'assistant',
    messageType: 'agent_response',
    timestamp: new Date('2026-12-08T09:12:40+01:00'),
    content: `Ich habe **Raumliste_Einreichung.xlsx (V3)** Zeile für Zeile mit **Raumliste_Ausführung.pdf (V4)** abgeglichen.

- **3 Räume geändert**: Top 4.02 Abstellraum 4,10 → 3,85 m², Top 4.05 Bad 5,60 → 6,05 m², Fahrradraum EG 28,0 → 31,5 m².
- **1 Raum neu**: Müllraum UG (12,4 m²).
- **Keine Räume entfallen.**

Soll ich das als Aufgabe anlegen, damit der Abgleich bei jeder neuen Fassung wieder läuft?`,
    stages: {
      followUps: {
        items: [{ question: 'Als wiederkehrende Aufgabe einrichten' }, { question: 'Nur die Flächenänderungen über 2 % zeigen' }],
      },
    },
  },
]

export function WorkspaceChat({ projectId }: { projectId: string }): JSX.Element {
  const fresh = useSearchParams()?.get('new') === '1'
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const conversation = {
      id: 'ws-conv',
      userId: NO_SIGN_IN_USER_ID,
      projectId,
      title: 'Raumlisten abgleichen',
      messages: fresh ? [] : MESSAGES,
      createdAt: new Date('2026-12-08T09:12:00+01:00'),
      updatedAt: new Date('2026-12-08T09:12:40+01:00'),
    }
    useChatStore.setState({ conversations: [conversation], currentConversation: conversation, hasHydrated: true })
    setReady(true)
  }, [projectId, fresh])

  const isThreadEmpty = useChatStore((s) => selectThreadPhase(s) === 'empty')

  return (
    <FloatingThread
      ready={ready}
      toolbar={<ChatToolbar onDeleteSession={() => undefined} isChatStarted={!isThreadEmpty} sessionTitle={isThreadEmpty ? '' : 'Raumlisten abgleichen'} />}
      composer={<InputArea isAuthenticated connectionMode="sse" />}
    />
  )
}
