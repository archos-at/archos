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
import { FilePreviewBridge } from '@/features/documents/components/file-preview-host'
import { ViewerActionHost } from '@/features/documents/components/viewer-action-host'
import { FloatingThread } from '../../_fixtures/floating-thread'
import { COMPARED_PLAN_CARD } from '../../_fixtures/compared-floor-plan'
import { playSourcedTurn, sourcedTurn } from './play-turn'
import { installSampleDocumentsFake } from '../../_fixtures/sample-documents-api'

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

const COMPARED: ChatMessage[] = [
  {
    id: 'ws-cq',
    role: 'user',
    messageType: 'user',
    content: 'Was hat sich im 2. OG von Index C auf Index D geändert?',
    timestamp: new Date('2026-12-08T09:20:00+01:00'),
  },
  {
    id: 'ws-ca',
    role: 'assistant',
    messageType: 'agent_response',
    timestamp: new Date('2026-12-08T09:20:30+01:00'),
    content: 'Vier Änderungen im Grundriss zählen, eine fünfte ist nur klein. Am meisten bewegt sich in **Top 13**: Das Zimmer gewinnt 3,35 m², die Wohnküche verliert sie.',
    cards: [COMPARED_PLAN_CARD],
  },
]

const SCENES = {
  sources: { title: 'Termin Küchenplaner', messages: sourcedTurn() },
  compare: { title: 'Index C und D vergleichen', messages: COMPARED },
  rooms: { title: 'Raumlisten abgleichen', messages: MESSAGES },
} as const

const isScene = (name: string): name is keyof typeof SCENES => name in SCENES

export function WorkspaceChat({ projectId }: { projectId: string }): JSX.Element {
  const search = useSearchParams()
  const fresh = search?.get('new') === '1'
  const named = search?.get('scene') ?? ''
  const scene = SCENES[isScene(named) ? named : 'rooms']
  const plays = named === 'sources' && search?.get('play') === '1'
  const [ready, setReady] = useState(false)
  useEffect(() => {
    installSampleDocumentsFake(projectId)
    const conversation = {
      id: 'ws-conv',
      userId: NO_SIGN_IN_USER_ID,
      projectId,
      title: scene.title,
      messages: fresh ? [] : [...scene.messages],
      createdAt: new Date('2026-12-08T09:12:00+01:00'),
      updatedAt: new Date('2026-12-08T09:12:40+01:00'),
    }
    useChatStore.setState({ projectId, conversations: [conversation], currentConversation: conversation, hasHydrated: true })
    setReady(true)
    return plays ? playSourcedTurn() : undefined
  }, [projectId, fresh, scene, plays])

  const isThreadEmpty = useChatStore((s) => selectThreadPhase(s) === 'empty')

  return (
    <FilePreviewBridge side={projectId}>
      <ViewerActionHost />
      <FloatingThread
        className="h-full"
        ready={ready}
        toolbar={<ChatToolbar onDeleteSession={() => undefined} isChatStarted={!isThreadEmpty} sessionTitle={isThreadEmpty ? '' : scene.title} />}
        composer={<InputArea isAuthenticated connectionMode="sse" />}
      />
    </FilePreviewBridge>
  )
}
