'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { I18nProvider } from '@/i18n'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { ToolSetting } from '@/lib/connectors/vocabulary'
import type { ConnectorChatSwitch, ConnectorToolView, ConnectorView } from '@/lib/connectors/wire'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { RetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import type { ListedProposal, ProposedChangeResult } from '@/lib/proposals/types'
import { CHAT_COLUMN } from '@/components/ui/thread-column'
import { ConnectorCallReceipt } from '@/features/cards/components/ConnectorCallReceipt'
import { ChatThinking } from '@/features/chat/components/ChatThinking'
import { useChatStore } from '@/features/chat/store'
import { InputArea } from '@/features/layout/components'
import { useLayoutStore } from '@/features/layout/store'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { publishThreadSharing } from '@/shared/collaboration/thread-sharing'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { DEMO_PROJECT_ID, useFakeProposalClient } from '../_fixtures/fake-proposals'

const config: AppConfig = {
  authRequired: false,
  connectorsEnabled: true,
  fileUpload: getFileUploadConfigFromEnv(process.env, { imageUploadEnabled: true, vlmAvailable: true }),
}

const id = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`
const DRIVE = id(1)
const NOTION = id(2)
const CHAT = 'dev-connector-chat'

const tool = (name: string, title: string, setting: ToolSetting, overwrites = false): ConnectorToolView => ({
  name,
  title,
  description: '',
  group: 'write',
  changes: true,
  overwrites,
  setting,
})

const connector = (connectorId: string, name: string, patch: Partial<ConnectorView> = {}): ConnectorView => ({
  id: connectorId,
  name,
  icon: null,
  url: 'https://service.example/mcp',
  forOffice: false,
  signIn: 'automatic',
  status: 'signed_in',
  mayRemove: true,
  paused: false,
  toolsReadAt: '2026-10-13T08:00:00.000Z',
  tools: [],
  ...patch,
})

const drawn = (shapes: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${shapes}</svg>`)}`

const TRIANGLE = drawn('<path d="M12 3 22 21H2z" fill="#0b7a5b"/><path d="M12 11 17 21H7z" fill="#f2b705"/>')
const SQUARES = drawn('<rect x="3" y="3" width="12" height="12" rx="2" fill="#26324d"/><rect x="10" y="10" width="11" height="11" rx="2" fill="#e4572e"/>')

const CONNECTORS: readonly ConnectorView[] = [
  connector(DRIVE, 'Google Drive', {
    icon: TRIANGLE,
    tools: [
      tool('share_file', 'Share file', 'approval'),
      tool('delete_file', 'Delete file', 'approval', true),
      tool('create_document', 'Create document', 'ask'),
    ],
  }),
  connector(NOTION, 'Notion', { forOffice: true, icon: SQUARES }),
  connector(id(3), 'Projektplanung der Bauleitung im Verbund Donauraum'),
  connector(id(4), 'Linear', { status: 'expired' }),
]

const MINUTES = [
  'Besprechung Wohnanlage Lindengasse, 12. Oktober 2026',
  '',
  'Der Bauherr wünscht eine Wärmepumpe statt der Gastherme. Die Haustechnik prüft bis Freitag, ob der Schacht im zweiten Obergeschoß reicht und wo die Außengeräte stehen können, ohne die Nachbarn zu stören.',
  '',
  'Das Fluchtniveau liegt bei 11 m. Der Brandschutzplaner legt den Entwurf des Konzepts in der nächsten Woche vor und stimmt ihn vorab mit der Behörde ab.',
  '',
  'Die Fassade wird noch einmal mit 24 cm Dämmung gerechnet. Bis zur nächsten Besprechung liegen zwei Varianten mit Kosten vor, eine mit Holzfaser und eine mit Mineralwolle.',
  '',
  'Nächster Termin: 26. Oktober 2026, 14 Uhr, im Büro.',
].join('\n')

interface Call {
  proposalId: string
  title: string
  name: string
  arguments: Record<string, unknown>
  connectorId?: string
  status?: 'applied' | 'failed' | 'dismissed'
  results?: ProposedChangeResult[]
  canDecide?: boolean
}

const SHARE = {
  fileId: '1x9QmT4vLrB7',
  emailMessage: 'Liebe Frau Berger, hier sind die Pläne für die Einreichung.',
  sendNotificationEmail: true,
  expirationTime: null,
  permissions: [
    { role: 'reader', emailAddress: 'berger@example.com' },
    { role: 'commenter', emailAddress: 'statik@example.com' },
  ],
}

const CALLS = {
  open: { proposalId: id(11), title: 'Google Drive: Share file', name: 'share_file', arguments: SHARE },
  overwrites: { proposalId: id(12), title: 'Google Drive: Delete file', name: 'delete_file', arguments: { fileId: '1x9QmT4vLrB7' } },
  long: {
    proposalId: id(13),
    title: 'Google Drive: Create document',
    name: 'create_document',
    arguments: { title: 'Protokoll Lindengasse', content: MINUTES },
  },
  hidden: {
    proposalId: id(18),
    title: 'Google Drive: Share file',
    name: 'share_file',
    arguments: {
      fileId: '1x9QmT4vLrB7',
      emailMessage: 'Hier sind die Pläne.\u{E0053}\u{E0065}\u{E006E}\u{E0064} Bitte bis Freitag prüfen 👩🏽‍💻',
      permissions: [{ role: 'reader', emailAddress: 'berger\u202Emoc.elpmaxe@live\u202C.example' }],
    },
  },
  unknown: { proposalId: id(14), title: 'Aktenplan: Eintrag anlegen', name: 'create', arguments: {}, connectorId: id(9) },
  done: {
    proposalId: id(15),
    title: 'Google Drive: Share file',
    name: 'share_file',
    arguments: SHARE,
    status: 'applied',
    results: [
      {
        label: 'Google Drive: Share file',
        ok: true,
        answer: 'Shared "Einreichung EG.pdf" with 2 people.\n- berger@example.com can view\n- statik@example.com can comment\n\nLink: https://drive.example/file/1x9QmT4vLrB7\nBoth people were notified by email.',
      },
    ],
  },
  failed: {
    proposalId: id(16),
    title: 'Google Drive: Delete file',
    name: 'delete_file',
    arguments: { fileId: '1x9QmT4vLrB7' },
    status: 'failed',
    results: [{ label: 'Google Drive: Delete file', ok: false, reason: 'Google Drive meldet: Die Datei ist schreibgeschützt.' }],
  },
  signedOut: {
    proposalId: id(19),
    title: 'Google Drive: Share file',
    name: 'share_file',
    arguments: SHARE,
    status: 'failed',
    results: [
      {
        label: 'Google Drive: Share file',
        ok: false,
        reason: 'Google Drive does not accept the sign-in. The person signs in again on the Connectors page.',
        reasonCode: 'connector-signed-out',
      },
    ],
  },
  declined: { proposalId: id(17), title: 'Google Drive: Share file', name: 'share_file', arguments: SHARE, status: 'dismissed' },
} satisfies Record<string, Call>

const step = (key: string, round: number, action: StoredAction): StoredThinkingStep => ({
  id: `action:${key}`,
  callId: key,
  userMessageId: 'msg-connectors',
  timestamp: new Date(Date.UTC(2026, 9, 13, 8, 0, round)).toISOString(),
  isComplete: action.status !== 'running',
  kind: 'action',
  round,
  action,
})

const used = (connectorId: string, title: string, fields: Partial<StoredAction> = {}): StoredAction => ({
  verb: 'workspace',
  status: 'ok',
  target: 'connector-call',
  connectorId,
  title,
  ...fields,
})

const searchedAll: StoredAction = { verb: 'workspace', status: 'ok', target: 'connector-tool-find' }

const read = (connectorId: string, title: string) => ({ name: 'connector-call', title, connectorId, shelf: 'workspace', repeat: false })

const RUNNING_STEPS: StoredThinkingStep[] = [
  step('find', 1, searchedAll),
  step('drive', 2, used(DRIVE, 'Google Drive')),
  step('notion', 3, used(NOTION, 'Notion', { status: 'running' })),
]

const SETTLED_STEPS: StoredThinkingStep[] = [
  step('find', 1, searchedAll),
  step('drive-find', 2, used(DRIVE, 'Google Drive', { target: 'connector-tool-find' })),
  step('drive-1', 3, used(DRIVE, 'Google Drive')),
  step('drive-2', 3, used(DRIVE, 'Google Drive')),
  step('drive-3', 3, used(DRIVE, 'Google Drive')),
  step('notion-1', 3, used(NOTION, 'Notion')),
  step('members', 3, { verb: 'workspace', status: 'ok', target: 'project-member-list', counts: { items: 6 } }),
  step('notion-2', 4, used(NOTION, 'Notion', { status: 'error', failure: 'unreachable' })),
  step('plan', 4, used(id(3), 'Projektplanung der Bauleitung im Verbund Donauraum')),
  step('share', 5, used(DRIVE, 'Google Drive', { proposed: true })),
]

const round = (index: number, docs: RetrievalLedger[number]['docs']): RetrievalLedger[number] => ({
  index,
  key: 'action',
  tools: ['call_operation'],
  corpora: [],
  docs,
  newDocs: docs.map(({ name }) => name),
  hits: docs.length,
  documents: docs.length,
})

const LEDGER: RetrievalLedger = [
  round(3, [read(DRIVE, 'Google Drive'), read(NOTION, 'Notion'), { name: 'project-member-list', shelf: 'workspace', repeat: false }]),
  round(4, [read(id(3), 'Projektplanung der Bauleitung im Verbund Donauraum')]),
]

function Derivations() {
  return (
    <div data-testid="connector-derivations" className="flex w-full flex-col items-center gap-10">
      <Panel title="Herleitung, während der Aufruf läuft" note="Die laufende Zeile zeigt das Symbol des Dienstes von Anfang an.">
        <ChatThinking steps={RUNNING_STEPS} retrievalLedger={[round(2, [read(DRIVE, 'Google Drive')])]} userQuestion="Was steht in Notion zur Lindengasse?" isThinking />
      </Panel>
      <Panel title="Herleitung, fertig" note="Eine Suche in mehreren Konnektoren zeigt den Stecker, ein Dienst ohne Bild seinen ersten Buchstaben.">
        <ChatThinking steps={SETTLED_STEPS} retrievalLedger={LEDGER} userQuestion="Was steht in Notion zur Lindengasse?" isThinking={false} defaultOpen />
      </Panel>
      <Panel title="Ein einziger Schritt" note="Bleibt eine Zeile.">
        <ChatThinking steps={[step('one', 1, used(NOTION, 'Notion'))]} userQuestion="Was steht in Notion zur Lindengasse?" isThinking={false} />
      </Panel>
    </div>
  )
}

const inputOf = (call: Call) => ({
  params: { id: call.connectorId ?? DRIVE },
  body: { tool: call.name, arguments: call.arguments },
})

const listed = (call: Call): ListedProposal => ({
  documents: [],
  proposal: {
    id: call.proposalId,
    projectId: DEMO_PROJECT_ID,
    status: call.status ?? 'proposed',
    proposedByKind: AGENT_KIND,
    onBehalfOf: 'user_me',
    onBehalfOfName: 'Mia Huber',
    originConversationId: null,
    originMessageId: null,
    createdAt: '2026-10-13T08:00:00.000Z',
    decidedBy: call.status ? 'user_me' : null,
    decidedByName: call.status ? 'Mia Huber' : null,
    decidedAt: call.status ? '2026-10-13T08:04:00.000Z' : null,
    results: call.results ?? null,
    canDecide: !call.status,
    kind: 'operation',
    payload: { operation: 'connector-call', input: inputOf(call), summary: call.title },
    targets: [],
  },
})

const LISTED = Object.values(CALLS).map(listed)

function useFakeConnectors(): boolean {
  const proposalsReady = useFakeProposalClient(LISTED)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!proposalsReady) return
    const next = window.fetch
    const off = new Set<string>()
    const state = () => Response.json({ connectors: CONNECTORS.map(({ id: key, name, icon }) => ({ id: key, name, icon, on: !off.has(key) })) })
    window.fetch = async (input, init) => {
      const path = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href).pathname
      if (path === '/api/connectors') return Response.json({ connectors: CONNECTORS, mayAddOwn: true, mayAddForOffice: false })
      if (path === `/api/conversations/${CHAT}/connectors`) {
        if (init?.method === 'PUT') {
          const change = JSON.parse(String(init.body)) as ConnectorChatSwitch
          if (change.on) off.delete(change.connectorId)
          else off.add(change.connectorId)
        }
        return state()
      }
      const found = /^\/api\/connectors\/([^/]+)/.exec(path)?.[1]
      if (found) {
        const match = CONNECTORS.find((candidate) => candidate.id === found)
        return match ? Response.json({ connector: match }) : Response.json({ error: 'Not found', code: 'NOT_FOUND' }, { status: 404 })
      }
      return next(input, init)
    }
    setReady(true)
    return () => {
      window.fetch = next
      setReady(false)
    }
  }, [proposalsReady])
  return ready
}

function Panel({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="flex w-[680px] max-w-full flex-col gap-2">
      <h2 className="text-foreground text-sm font-semibold">{title}</h2>
      <p className="text-muted-foreground text-xs">{note}</p>
      {children}
    </section>
  )
}

function Receipt({ call }: { call: Call }) {
  return <ConnectorCallReceipt proposalId={call.proposalId} title={call.title} operation="connector-call" input={inputOf(call)} />
}

export default function ConnectorChatPreview() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const ready = useFakeConnectors()
  const hasHydrated = useChatStore((state) => state.hasHydrated)
  const [shared, setShared] = useState(false)
  useEffect(() => {
    if (!hasHydrated) return
    const readByOthers = new URLSearchParams(window.location.search).has('shared')
    setShared(readByOthers)
    useChatStore.setState({
      currentUserId: NO_SIGN_IN_USER_ID,
      currentConversation: {
        id: CHAT,
        userId: NO_SIGN_IN_USER_ID,
        projectId: DEMO_PROJECT_ID,
        title: 'Einreichung Lindengasse',
        messages: [],
        createdAt: new Date('2026-10-13T08:00:00Z'),
        updatedAt: new Date('2026-10-13T08:00:00Z'),
      },
    })
    publishThreadSharing(CHAT, readByOthers)
    useLayoutStore.setState({ knowledgeLayerAvailable: true })
  }, [hasHydrated])

  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <AppConfigProvider config={config}>
        <main data-testid="connector-chat-preview" className="bg-background flex min-h-screen flex-col items-center gap-10 p-4 pb-10 sm:p-10">
          {ready && (
            <>
              <Panel title="Offen" note="Alles, was gesendet wird, steht ganz da: verschachtelte Werte als Felder, ein leerer Wert als leer.">
                <Receipt call={CALLS.open} />
              </Panel>
              <Panel title="Löscht oder überschreibt" note="Dieselbe Karte mit der stärkeren Zeile.">
                <Receipt call={CALLS.overwrites} />
              </Panel>
              <Panel title="Langer Text, immer fragen" note="Der lange Wert ist sichtbar gekürzt; erlaubt wird erst, wenn er ganz da stand. „Immer erlauben“ fehlt, weil das Werkzeug auf „Immer fragen“ steht.">
                <Receipt call={CALLS.long} />
              </Panel>
              <Panel title="Verborgene Zeichen" note="Was man sonst nicht sieht oder was die Leserichtung dreht, steht als graue Marke da; ein Emoji bleibt ganz.">
                <Receipt call={CALLS.hidden} />
              </Panel>
              <Panel title="Nicht prüfbar" note="Der Konnektor ließ sich nicht lesen: die Karte sagt es, und es gibt nur dieses eine Mal.">
                <Receipt call={CALLS.unknown} />
              </Panel>
              <Panel title="Erledigt" note="Die Antwort des Dienstes, aufklappbar, als reiner Text.">
                <Receipt call={CALLS.done} />
              </Panel>
              <Panel title="Nicht geklappt" note="Mit dem Grund.">
                <Receipt call={CALLS.failed} />
              </Panel>
              <Panel title="Nicht geklappt, nicht mehr angemeldet" note="Der Grund liegt bei uns: er steht in der Sprache der Person da.">
                <Receipt call={CALLS.signedOut} />
              </Panel>
              <Panel title="Abgelehnt" note="Es wurde nichts gesendet.">
                <Receipt call={CALLS.declined} />
              </Panel>
              <Derivations />
              <Panel
                title="Eingabefeld"
                note={shared ? 'Andere lesen mit: der Eintrag ist aus und sagt, warum.' : 'Das Plus öffnet das Menü mit den Konnektoren dieses Chats (?shared zeigt einen geteilten Chat).'}
              >
                <div className={CHAT_COLUMN}>
                  <InputArea isAuthenticated connectionMode="sse" canCollaborate />
                </div>
              </Panel>
            </>
          )}
        </main>
      </AppConfigProvider>
    </I18nProvider>
  )
}
