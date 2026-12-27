'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { InputArea } from '@/features/layout/components/InputArea'
import { useLayoutStore } from '@/features/layout/store'
import type { ListedProposal, ProposedChangeResult, ProposedChangeView } from '@/lib/proposals/types'
import { publishThreadSharing } from '@/shared/collaboration/thread-sharing'
import { DEMO_PROJECT_ID } from '../_fixtures/fake-proposals'
import { FloatingThread } from '../_fixtures/floating-thread'
import { installFakeSocket, type PlayedTurn } from '../turn-outcomes/fake-socket'
import type { TimedBody } from '../turn-outcomes/scenarios'
import { CALLS, CHAT, DRIVE, listed, useFakeConnectors, type Call } from './calls'

const QUESTION = 'Teile den Grundriss EG für die Einreichung mit Frau Berger und dem Statiker.'
const QUESTION_ID = '00000000-0000-4000-8000-000000000401'
const WAITING_ID = '00000000-0000-4000-8000-000000000402'
const ANSWER_ID = '00000000-0000-4000-8000-000000000403'
const HARNESS_STORAGE_KEY = 'chat-store:connector-approval'

const ANSWERS = {
  applied:
    'Der Grundriss EG ist geteilt. Frau Berger kann ihn ansehen, das Statikbüro kann kommentieren. Beide haben eine Nachricht mit dem Link bekommen.',
  failed: 'Das Teilen hat nicht geklappt: Die Datei ist in Google Drive schreibgeschützt. Heben Sie den Schutz dort auf, dann versuche ich es noch einmal.',
  dismissed: 'In Ordnung, ich habe nichts geteilt. Den Grundriss EG können Sie im Projekt unter Einreichung öffnen und selbst verschicken.',
} as const

type Ending = keyof typeof ANSWERS

const action = (at: number, callId: string, target: string, fields: Record<string, unknown> = {}): TimedBody => ({
  at,
  body: {
    type: 'STEP_FINISHED',
    step: { id: `action:${callId}`, kind: 'action', round: 1, call_id: callId, verb: 'workspace', status: 'ok', target, elapsed_ms: 300, ...fields },
  },
})

const onDrive = { connector_id: DRIVE, title: 'Google Drive' }

const spoken = (text: string, start: number): TimedBody[] => {
  const words = text.split(/(?<= )/)
  return [
    { at: start, body: { type: 'TEXT_MESSAGE_START', message_id: ANSWER_ID } },
    ...words.map((delta, index) => ({ at: start + 40 * (index + 1), body: { type: 'TEXT_MESSAGE_CONTENT', message_id: ANSWER_ID, delta } })),
    { at: start + 40 * (words.length + 1), body: { type: 'TEXT_MESSAGE_END', message_id: ANSWER_ID } },
    { at: start + 40 * (words.length + 2), body: { type: 'RUN_FINISHED', outcome: 'answered', result: { message_id: ANSWER_ID, text } } },
  ]
}

const played = (call: Call, ending: () => Ending): PlayedTurn => ({
  script: [
    { at: 0, body: { type: 'RUN_STARTED', message_id: WAITING_ID } },
    action(300, 'files', 'document-list', { counts: { documents: 3 } }),
    action(700, 'find', 'connector-tool-find', onDrive),
    action(1100, 'share', 'connector-call', { ...onDrive, proposed: true }),
    {
      at: 1400,
      body: {
        type: 'RUN_FINISHED',
        outcome: 'awaiting_input',
        result: {
          message_id: WAITING_ID,
          text: '',
          pending_interaction: { interaction_id: 'approval-1', text: call.title, input: 'text', options: [], questions: [], expires_at: 0, proposal_id: call.proposalId },
        },
      },
    },
  ],
  get goesOn(): TimedBody[] {
    const how = ending()
    return [
      { at: 200, body: { type: 'RUN_STARTED', message_id: ANSWER_ID } },
      ...(how === 'dismissed' ? [] : [action(900, 'shared', 'connector-call', { ...onDrive, status: how === 'failed' ? 'error' : 'ok' })]),
      ...spoken(ANSWERS[how], 2000),
    ]
  },
})

const RESULTS: Record<Exclude<Ending, 'dismissed'>, ProposedChangeResult[]> = {
  applied: CALLS.done.results,
  failed: CALLS.failed.results,
}

const decided = (call: Call, status: Ending): ProposedChangeView => ({
  ...(listed(call) as ListedProposal).proposal,
  status,
  canDecide: false,
  decidedBy: 'user_me',
  decidedByName: 'Mia Huber',
  decidedAt: new Date().toISOString(),
  results: status === 'dismissed' ? null : RESULTS[status].map((result) => ({ ...result, label: call.title })),
})

const message = (fields: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'role' | 'content' | 'messageType'>): ChatMessage => ({
  timestamp: new Date(Date.now() - 60_000),
  ...fields,
})

const stalledThread = (call: Call): ChatMessage[] => [
  message({ id: QUESTION_ID, role: 'user', messageType: 'user', content: QUESTION }),
  message({
    id: WAITING_ID,
    role: 'assistant',
    messageType: 'prompt',
    content: call.title,
    promptId: 'approval-1',
    promptInputType: 'text',
    promptProposalId: call.proposalId,
    isPromptResponded: true,
    promptResponse: 'Einmal erlaubt',
  }),
]

const callNamed = (name: string): Call => (name in CALLS ? CALLS[name as keyof typeof CALLS] : CALLS.open)

const write = (text: string): void => {
  const field = document.querySelector('textarea')
  if (!field) return
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, text)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** `?approval=open|long|hidden|overwrites|unknown`, with `&ends=failed`, `&slow`, `&stalled` or `&searching`. */
export function ApprovalChat({ asked }: { asked: string }) {
  const params = useSearchParams()
  const call = callNamed(asked)
  const ends: Ending = params.get('ends') === 'failed' ? 'failed' : 'applied'
  const slow = params.has('slow')
  const searching = params.has('searching')
  const stalled = searching || params.has('stalled')
  const connectorsReady = useFakeConnectors()
  const hasHydrated = useChatStore((state) => state.hasHydrated)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!connectorsReady || !hasHydrated) return
    let now: ProposedChangeView = stalled ? decided(call, ends) : (listed(call) as ListedProposal).proposal
    const next = window.fetch
    window.fetch = async (input, init) => {
      const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href).pathname
      if (path === `/api/conversations/${CHAT}/messages`) return Response.json({ messages: [], nextCursor: null })
      if (path === `/api/conversations/${CHAT}/frames`) return Response.json({ available: true, newest: stalled && !searching ? null : `${Date.now()}-0`, now: Date.now() })
      if (path === `/api/proposals/${call.proposalId}`) return Response.json({ proposal: now })
      if (path === `/api/proposals/${call.proposalId}/apply` || path === `/api/proposals/${call.proposalId}/dismiss`) {
        const no = path.endsWith('/dismiss')
        await new Promise((resolve) => window.setTimeout(resolve, slow && !no ? 60_000 : 900))
        now = decided(call, no ? 'dismissed' : ends)
        return Response.json({ proposal: now })
      }
      return next(input, init)
    }
    let ending = false
    const stopSocket = installFakeSocket(played(call, () => (now.status === 'dismissed' ? 'dismissed' : ends)), {
      onOpen: () => {
        if (!ending) window.setTimeout(ask, 300)
      },
      onBody: () => undefined,
    })
    const ask = (): void => {
      if (stalled || ending) return
      write(QUESTION)
      window.setTimeout(() => {
        document.querySelector('textarea')?.focus()
        document.querySelector<HTMLElement>('[data-glyph="send"]')?.closest('button')?.click()
      }, 150)
    }
    const persistedAs = useChatStore.persist.getOptions().name
    useChatStore.persist.setOptions({ name: HARNESS_STORAGE_KEY })
    const conversation = {
      id: CHAT,
      userId: NO_SIGN_IN_USER_ID,
      projectId: DEMO_PROJECT_ID,
      title: 'Einreichung Lindengasse',
      messages: stalled ? stalledThread(call) : [],
      createdAt: new Date('2026-10-13T08:00:00Z'),
      updatedAt: new Date('2026-10-13T08:00:00Z'),
    }
    useChatStore.setState({ currentUserId: NO_SIGN_IN_USER_ID, currentConversation: conversation, conversations: [conversation], projectId: DEMO_PROJECT_ID })
    publishThreadSharing(CHAT, false)
    useLayoutStore.setState({ knowledgeLayerAvailable: true })
    setReady(true)
    return () => {
      ending = true
      stopSocket()
      window.fetch = next
      useChatStore.persist.clearStorage()
      useChatStore.persist.setOptions({ name: persistedAs })
    }
  }, [connectorsReady, hasHydrated, call, ends, slow, stalled, searching])

  return (
    <div className="bg-background flex h-dvh flex-col" data-testid="connector-approval-chat">
      <FloatingThread ready={ready} composer={<InputArea isAuthenticated connectionMode="websocket" canCollaborate />} />
    </div>
  )
}
