'use client'

import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { InputArea } from '@/features/layout/components'
import { ChatToolbar } from '@/features/layout/components/ChatToolbar'
import { selectThreadPhase } from '@/features/layout/lib/thread-phase'
import { serverSideKey, useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { CadClientProvider, CadOffer, OpenModelNotice, OpenModelProvider } from '@/features/cad'
import { ModelStart } from '@/features/cards/components/ModelStarters'
import { newestFiled } from '@/lib/cad/states/state-wire'
import { ProposalTransportProvider } from '@/features/cards/hooks/proposal-transport'
import { ChatArrivalProvider } from '@/features/layout/hooks/use-thread-phase'
import { fakeCadClient, isSceneName, PROJECT_ID, SCENES, sceneNamed } from '../../_fixtures/cad'
import { sharedModel } from '../../_fixtures/cad-model'
import { useSceneHost } from '../../_fixtures/cad-host'
import { ANSWER_TO_CHOICE, answeredWith, CAD_TURNS, CHANGES_IN_CHAT } from '../../_fixtures/cad-chat'
import { transportFor } from '../../_fixtures/cad-proposals'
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

const CHATS = {
  sources: { title: 'Termin Küchenplaner', messages: sourcedTurn() },
  compare: { title: 'Index C und D vergleichen', messages: COMPARED },
  rooms: { title: 'Raumlisten abgleichen', messages: MESSAGES },
} as const

const isChat = (name: string): name is keyof typeof CHATS => name in CHATS

const EARLIER = {
  id: 'ws-earlier',
  userId: NO_SIGN_IN_USER_ID,
  projectId: PROJECT_ID,
  title: 'Außenwände im 2. OG',
  messages: MESSAGES,
  createdAt: new Date('2026-12-07T15:00:00+01:00'),
  updatedAt: new Date('2026-12-07T15:20:00+01:00'),
}

const SIDES = { [serverSideKey('project', PROJECT_ID)]: { ids: [EARLIER.id], since: +EARLIER.updatedAt } }

const SETTLES_AFTER_MS = 6_000

const CHANGES = CHANGES_IN_CHAT.map(({ change }) => change)
const PROPOSALS = transportFor(CHANGES_IN_CHAT, CHANGES)

const PIECE_MS = 60
const THINKS_MS = 1_500

function answersInPieces(put: (messages: ChatMessage[], isStreaming: boolean) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const respond = (response: string): void => {
    const say = (length: number): void => {
      const done = length >= ANSWER_TO_CHOICE.length
      put(answeredWith(response, ANSWER_TO_CHOICE.slice(0, length)), !done)
      if (!done) timer = setTimeout(() => say(length + 12), length === 0 ? THINKS_MS : PIECE_MS)
    }
    say(0)
  }
  const takeOver = (): void => {
    if (useChatStore.getState().respondToInteractionFn !== respond) useChatStore.setState({ respondToInteractionFn: respond })
  }
  takeOver()
  const release = useChatStore.subscribe(takeOver)
  return () => {
    release()
    clearTimeout(timer)
    useChatStore.setState({ respondToInteractionFn: null })
  }
}

export function WorkspaceChat({ projectId }: { projectId: string }): JSX.Element {
  const params = useSearchParams()
  const fresh = params?.get('new') === '1'
  const turn = params?.get('turn') ?? null
  const named = params?.get('scene') ?? ''
  const chat = CHATS[isChat(named) ? named : 'rooms']
  const plays = named === 'sources' && params?.get('play') === '1'
  const name = params?.get('cad') ?? null
  const scene = isSceneName(name) ? sceneNamed(name) : null
  const client = useMemo(() => fakeCadClient(scene ?? SCENES.linked, CHANGES), [scene])
  const placed = useSceneHost(scene)
  const arrival = useMemo(() => ({ standing: scene ? <ModelStart projectId={projectId} filed={newestFiled([sharedModel()])}><CadOffer place="chat" /></ModelStart> : undefined }), [scene, projectId])
  const live = turn !== null && CAD_TURNS[turn]?.at(-1)?.isStreaming === true
  const [ready, setReady] = useState(false)
  useEffect(() => {
    installSampleDocumentsFake(projectId)
    const conversation = {
      id: 'ws-conv',
      userId: NO_SIGN_IN_USER_ID,
      projectId,
      title: chat.title,
      messages: fresh ? [] : ((turn && CAD_TURNS[turn]) || [...chat.messages]),
      createdAt: new Date('2026-12-08T09:12:00+01:00'),
      updatedAt: new Date('2026-12-08T09:12:40+01:00'),
    }
    useChatStore.setState({ projectId, conversations: fresh ? [conversation, EARLIER] : [conversation], serverSides: SIDES, currentUserId: NO_SIGN_IN_USER_ID, currentConversation: conversation, hasHydrated: true, isStreaming: live, currentUserMessageId: live ? 'cad-q' : null })
    setReady(true)
    if (plays) return playSourcedTurn()
    if (turn === 'question') return answersInPieces((messages, isStreaming) =>
      useChatStore.setState({ currentConversation: { ...conversation, messages }, isStreaming, currentUserMessageId: 'cad-q' })
    )
    if (turn !== 'settle') return
    const timer = setTimeout(
      () => useChatStore.setState({ currentConversation: { ...conversation, messages: CAD_TURNS.shown }, isStreaming: false, currentUserMessageId: null }),
      SETTLES_AFTER_MS
    )
    return () => clearTimeout(timer)
  }, [projectId, fresh, turn, live, chat, plays])

  const isThreadEmpty = useChatStore((s) => selectThreadPhase(s) === 'empty')

  if (!placed) return <></>
  const thread = (
    <ChatArrivalProvider value={arrival}>
        <ProposalTransportProvider value={PROPOSALS}>
          <FilePreviewBridge side={projectId}>
            <ViewerActionHost />
            <FloatingThread
              className="h-full"
              ready={ready}
              toolbar={<ChatToolbar onDeleteSession={() => undefined} isChatStarted={!isThreadEmpty} sessionTitle={isThreadEmpty ? '' : turn ? 'Modell Lindengasse prüfen' : chat.title} />}
              composer={
                <>
                  <OpenModelNotice />
                  <InputArea isAuthenticated connectionMode="sse" canCollaborate={turn !== null || scene !== null} />
                </>
              }
            />
          </FilePreviewBridge>
        </ProposalTransportProvider>
    </ChatArrivalProvider>
  )
  return (
    <CadClientProvider value={client}>
      {scene ? (
        <OpenModelProvider projectId={PROJECT_ID} office={scene.office}>
          {thread}
        </OpenModelProvider>
      ) : (
        thread
      )}
    </CadClientProvider>
  )
}
