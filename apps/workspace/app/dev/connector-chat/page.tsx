'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { notFound, useSearchParams } from 'next/navigation'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { I18nProvider } from '@/i18n'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { RetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import { CHAT_COLUMN } from '@/components/ui/thread-column'
import { ConnectorCallReceipt } from '@/features/cards/components/ConnectorCallReceipt'
import { ChatThinking } from '@/features/chat/components/ChatThinking'
import { useChatStore } from '@/features/chat/store'
import { InputArea } from '@/features/layout/components'
import { useLayoutStore } from '@/features/layout/store'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { publishThreadSharing } from '@/shared/collaboration/thread-sharing'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { DEMO_PROJECT_ID } from '../_fixtures/fake-proposals'
import { ApprovalChat } from './approval-chat'
import { CALLS, CHAT, DRIVE, NOTION, id, inputOf, useFakeConnectors, type Call } from './calls'

const config: AppConfig = {
  authRequired: false,
  connectorsEnabled: true,
  fileUpload: getFileUploadConfigFromEnv(process.env, { imageUploadEnabled: true, vlmAvailable: true }),
}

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

const read = (connectorId: string, title: string, detail?: string) => ({ name: 'connector-call', title, detail, connectorId, shelf: 'workspace', repeat: false })

const RUNNING_STEPS: StoredThinkingStep[] = [
  step('find', 1, searchedAll),
  step('drive', 2, used(DRIVE, 'Google Drive', { connectorTool: 'Search files' })),
  step('notion', 3, used(NOTION, 'Notion', { status: 'running', connectorTool: 'Create Notion pages' })),
]

const SETTLED_STEPS: StoredThinkingStep[] = [
  step('find', 1, searchedAll),
  step('drive-find', 2, used(DRIVE, 'Google Drive', { target: 'connector-tool-find' })),
  step('drive-1', 3, used(DRIVE, 'Google Drive', { connectorTool: 'Read file content' })),
  step('drive-2', 3, used(DRIVE, 'Google Drive', { connectorTool: 'Read file content' })),
  step('drive-3', 3, used(DRIVE, 'Google Drive', { connectorTool: 'Read file content' })),
  step('notion-1', 3, used(NOTION, 'Notion', { connectorTool: 'Search Notion' })),
  step('notion-pages', 3, used(NOTION, 'Notion', { connectorTool: 'Create Notion pages' })),
  step('members', 3, { verb: 'workspace', status: 'ok', target: 'project-member-list', counts: { items: 6 } }),
  step('notion-2', 4, used(NOTION, 'Notion', { status: 'error', failure: 'unreachable', connectorTool: 'Fetch Notion content' })),
  step('plan', 4, used(id(3), 'Projektplanung der Bauleitung im Verbund Donauraum')),
  step('share', 5, used(DRIVE, 'Google Drive', { proposed: true, connectorTool: 'Share file' })),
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
  round(3, [read(DRIVE, 'Google Drive', 'Read file content'), read(NOTION, 'Notion', 'Search Notion'), read(NOTION, 'Notion', 'Create Notion pages'), { name: 'project-member-list', shelf: 'workspace', repeat: false }]),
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
        <ChatThinking steps={[step('one', 1, used(NOTION, 'Notion', { connectorTool: 'Create Notion pages' }))]} userQuestion="Was steht in Notion zur Lindengasse?" isThinking={false} />
      </Panel>
    </div>
  )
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
  const asked = useSearchParams().get('approval')
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <AppConfigProvider config={config}>{asked === null ? <Everything /> : <ApprovalChat asked={asked} />}</AppConfigProvider>
    </I18nProvider>
  )
}

function Everything() {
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
    <main data-testid="connector-chat-preview" className="bg-background flex min-h-screen flex-col items-center gap-10 p-4 pb-10 sm:p-10">
      {ready && (
        <>
          <Panel title="Offen" note="Alles, was gesendet wird, steht ganz da: verschachtelte Werte als Felder, ein leerer Wert als leer.">
            <Receipt call={CALLS.open} />
          </Panel>
          <Panel title="Löscht oder überschreibt" note="Dieselbe Karte mit der stärkeren Zeile.">
            <Receipt call={CALLS.overwrites} />
          </Panel>
          <Panel title="Immer erlaubt, fragt trotzdem" note="Der Chat hat vertrauliche Unterlagen gelesen: die Karte sagt, warum sie fragt.">
            <Receipt call={CALLS.allowed} />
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
          <Panel title="Nicht geklappt" note="Mit den eigenen Worten des Dienstes, drei Zeilen und der Rest auf Wunsch.">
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
  )
}
