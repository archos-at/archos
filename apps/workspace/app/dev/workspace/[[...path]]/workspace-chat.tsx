'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { InputArea } from '@/features/layout/components'
import { ChatToolbar } from '@/features/layout/components/ChatToolbar'
import { selectThreadPhase } from '@/features/layout/lib/thread-phase'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { CadClientProvider } from '@/features/cad'
import { ModelStarters } from '@/features/cards/components/ModelStarters'
import { ProposalTransportProvider } from '@/features/cards/hooks/proposal-transport'
import { ChatArrivalProvider } from '@/features/layout/hooks/use-thread-phase'
import { fakeCadClient, SCENES } from '../../_fixtures/cad'
import { CAD_TURNS, CHAT_CHANGE } from '../../_fixtures/cad-chat'
import { transportFor } from '../../_fixtures/cad-proposals'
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

const SETTLES_AFTER_MS = 6_000

const CHANGES = [CHAT_CHANGE.change]
const CAD_CLIENT = fakeCadClient(SCENES.linked, CHANGES)
const PROPOSALS = transportFor([CHAT_CHANGE], CHANGES)

export function WorkspaceChat({ projectId }: { projectId: string }): JSX.Element {
  const params = useSearchParams()
  const fresh = params?.get('new') === '1'
  const turn = params?.get('turn') ?? null
  const model = params?.get('model') ?? null
  const arrival = useMemo(
    () => ({
      standing: model ? (
        <ModelStarters model={{ name: 'Lindengasse 12, Einreichung', selected: model === 'selected' ? 17 : 0 }} />
      ) : undefined,
    }),
    [model]
  )
  const live = turn === 'streaming' || turn === 'settle'
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const conversation = {
      id: 'ws-conv',
      userId: NO_SIGN_IN_USER_ID,
      projectId,
      title: 'Raumlisten abgleichen',
      messages: fresh ? [] : ((turn && CAD_TURNS[turn]) || MESSAGES),
      createdAt: new Date('2026-12-08T09:12:00+01:00'),
      updatedAt: new Date('2026-12-08T09:12:40+01:00'),
    }
    useChatStore.setState({ projectId, conversations: [conversation], currentConversation: conversation, hasHydrated: true, isStreaming: live, currentUserMessageId: live ? 'cad-q' : null })
    setReady(true)
    if (turn !== 'settle') return
    const timer = setTimeout(
      () => useChatStore.setState({ currentConversation: { ...conversation, messages: CAD_TURNS.shown }, isStreaming: false, currentUserMessageId: null }),
      SETTLES_AFTER_MS
    )
    return () => clearTimeout(timer)
  }, [projectId, fresh, turn, live])

  const isThreadEmpty = useChatStore((s) => selectThreadPhase(s) === 'empty')

  return (
    <ChatArrivalProvider value={arrival}>
      <CadClientProvider value={CAD_CLIENT}>
        <ProposalTransportProvider value={PROPOSALS}>
          <FloatingThread
            ready={ready}
            toolbar={<ChatToolbar onDeleteSession={() => undefined} isChatStarted={!isThreadEmpty} sessionTitle={isThreadEmpty ? '' : turn ? 'Modell Lindengasse prüfen' : 'Raumlisten abgleichen'} />}
            composer={<InputArea isAuthenticated connectionMode="sse" canCollaborate={turn !== null || model !== null} />}
          />
        </ProposalTransportProvider>
      </CadClientProvider>
    </ChatArrivalProvider>
  )
}
