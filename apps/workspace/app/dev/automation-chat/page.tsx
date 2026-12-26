'use client'

import { useEffect, useState, type JSX } from 'react'
import { NO_SIGN_IN_USER_ID } from '@/adapters/auth/use-auth'
import { THREAD_COLUMN } from '@/components/ui/thread-column'
import { FileDraftCard } from '@/features/cards/components/FileDraftCard'
import { OperationProposalReceipt } from '@/features/cards/components/operation-receipts'
import { resetDecidedProposals } from '@/features/cards/decided-proposals'
import { AgentResponse } from '@/features/chat/components/AgentResponse'
import { UserMessage } from '@/features/chat/components/UserMessage'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { InputArea } from '@/features/layout/components'
import { ChatToolbar } from '@/features/layout/components/ChatToolbar'
import { I18nProvider } from '@/i18n'
import { AGENT_KIND } from '@/lib/agent-kind'
import type { ListedProposal } from '@/lib/proposals/types'
import type { RunView } from '@/lib/runs/run-ledger-types'
import { runChatId } from '@/lib/tasks/task-thread'
import { publishThreadRole } from '@/shared/collaboration/thread-sharing'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider, type AppConfig } from '@/shared/context'
import { AutomationPreviewLinks } from '../_fixtures/automation-links'
import { installConnectionHealthFake } from '../_fixtures/connection-health'
import { useFakeProposalClient } from '../_fixtures/fake-proposals'
import { DevRailShell } from '../_fixtures/rail-shell'

const CONFIG: AppConfig = { authRequired: false, fileUpload: getFileUploadConfigFromEnv() }
const PROJECT = 'proj-demo'
const ME = NO_SIGN_IN_USER_ID
const RUN = '0e1b2c3d-1111-4111-8111-111111111111'
const PROPOSAL = '00000000-0000-4000-8000-000000000401'
const TITLE = 'Offene Punkte aus den Protokollen'
const STARTED = '2026-12-22T07:00:00.000Z'

const input = {
  params: { id: PROJECT },
  body: {
    name: TITLE,
    prompt: 'Sammle die offenen Punkte aus den Protokollen der Woche in einer Liste.',
    grounding: {
      documents: [
        { documentId: 'd1', name: 'Protokoll Jour fixe 12.pdf' },
        { documentId: 'd2', name: 'Protokoll Jour fixe 13.pdf' },
      ],
      guidelines: [],
    },
    brief: {
      output: { format: 'excel', template: 'Punkteliste', structure: ['Punkt', 'Zuständig', 'Frist', 'Quelle'] },
      rules: [{ text: 'Erledigte Punkte weglassen.' }, { text: 'Nach Frist sortieren.', assumed: true }],
      criteria: [{ text: 'Jeder Punkt nennt sein Protokoll.', assumed: true }],
      missing: ['Protokoll der letzten Baubesprechung'],
      folder: 'Protokolle/Punktelisten',
      scope: 'project',
    },
  },
}

installConnectionHealthFake()

const PROPOSALS: ListedProposal[] = [
  {
    proposal: {
      id: PROPOSAL,
      projectId: PROJECT,
      status: 'proposed',
      proposedByKind: AGENT_KIND,
      onBehalfOf: ME,
      onBehalfOfName: 'Mia Huber',
      originConversationId: null,
      originMessageId: null,
      createdAt: STARTED,
      decidedBy: null,
      decidedByName: null,
      decidedAt: null,
      results: null,
      canDecide: true,
      kind: 'operation',
      payload: { operation: 'task-create', input, summary: TITLE },
    },
    documents: [],
  },
]

const VIEWS = ['setup', 'approval', 'other', 'filed', 'question'] as const
type View = (typeof VIEWS)[number]

const runView = (view: View): RunView => ({
  runId: RUN,
  taskId: 't-punkte',
  conversationId: runChatId(RUN),
  messageId: null,
  status: view === 'question' ? 'waiting' : 'succeeded',
  ledger: null,
  createdAt: STARTED,
  updatedAt: STARTED,
  report: { text: null, truncated: false, filedDocumentId: view === 'filed' ? 'doc-1' : null },
  ...(view === 'question'
    ? {}
    : {
        approval: {
          state: view === 'filed' ? 'filed' : 'open',
          format: 'excel',
          approverUserId: view === 'other' ? 'user_anna' : ME,
          approverName: view === 'other' ? 'Anna Berger' : 'Mia Huber',
          folder: 'Protokolle/Punktelisten',
        },
      }),
})

const question = {
  id: 'm-question',
  role: 'assistant',
  content: '',
  timestamp: new Date(STARTED),
  messageType: 'prompt',
  promptId: 'dev-run-question',
  promptQuestions: [
    {
      header: 'Datum',
      question: 'Welches Datum gilt für die Abgabe der Statik?',
      options: [
        { label: '28. Dezember', description: 'Protokoll Jour fixe 13' },
        { label: '29. Dezember', description: 'Protokoll Jour fixe 12' },
      ],
    },
  ],
} as ChatMessage

const RESULT =
  'Ein Kriterium ist nicht erfüllt: Punkt 4 nennt kein Protokoll.\n\nDie Liste enthält **5 offene Punkte**. Zwei davon sind seit mehr als zwei Wochen offen.'

/** The applied proposal with what the product answers: the task, and its run when it was started at once. */
async function withCreatedTask(answer: Response, sent: BodyInit | null | undefined): Promise<Response> {
  if (!answer.ok) return answer
  const { proposal } = (await answer.json()) as ListedProposal
  const started = String(sent).includes('"start":true')
  const keptAnswer = {
    task: { id: 't-punkte' },
    ...(started ? { run: { id: RUN, conversationId: runChatId(RUN), runMessageId: null } } : {}),
  }
  return Response.json({ proposal: { ...proposal, results: [{ ...proposal.results?.[0], keptAnswer }] } })
}

function useRunBackend(view: View | null): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!view) return
    resetDecidedProposals()
    const real = window.fetch
    let current = runView(view)
    window.fetch = async (request, init) => {
      const url = new URL(request instanceof Request ? request.url : request.toString(), window.location.href)
      if (url.pathname === `/api/projects/${PROJECT}/runs/${RUN}`) return Response.json(current)
      if (url.pathname === `/api/projects/${PROJECT}/runs/${RUN}/review`) {
        current = runView('filed')
        return Response.json({ run: {} })
      }
      const answer = await real(request, init)
      return url.pathname === `/api/proposals/${PROPOSAL}/apply` ? withCreatedTask(answer, init?.body) : answer
    }
    const now = new Date(STARTED)
    useChatStore.setState({
      currentUserId: ME,
      hasHydrated: true,
      projectId: PROJECT,
      currentConversation: {
        id: view === 'setup' ? 'conv-setup' : runChatId(RUN),
        userId: ME,
        projectId: PROJECT,
        title: view === 'setup' ? 'Automatisierung einrichten' : TITLE,
        createdAt: now,
        updatedAt: now,
        messages: view === 'question' ? [question] : [],
      },
    })
    publishThreadRole(view === 'setup' ? 'conv-setup' : runChatId(RUN), 'owner')
    setReady(true)
    return () => {
      window.fetch = real
      setReady(false)
    }
  }, [view])
  return ready
}

const ANSWERED_AFTER_MS = 1_500

/** An answer to the open question leads to the result the run then has. */
function useAnsweredRun(view: View | null): void {
  const answered = useChatStore((state) => state.isStreaming) && view === 'question'
  useEffect(() => {
    if (!answered) return
    const ends = setTimeout(() => window.location.assign('/dev/automation-chat?view=approval'), ANSWERED_AFTER_MS)
    return () => clearTimeout(ends)
  }, [answered])
}

function Thread({ view }: { view: View }): JSX.Element {
  if (view === 'setup') {
    const message = new URLSearchParams(window.location.search).get('message')
    return (
      <>
        {message && <UserMessage content={message} timestamp={STARTED} />}
        <OperationProposalReceipt proposalId={PROPOSAL} title={TITLE} operation="task-create" input={input} />
      </>
    )
  }
  return (
    <>
      <UserMessage content={input.body.prompt} timestamp={STARTED} sentAutomatically />
      {view !== 'question' && (
        <>
          <AgentResponse content={RESULT} timestamp={STARTED} />
          <FileDraftCard title="Punkteliste" path="/drafts/Punkteliste.xlsx" bytes={18_400} version={1} cardKey="draft-0" />
        </>
      )}
    </>
  )
}

/** The chats of an automation: `?view=` one of `VIEWS`. */
export default function AutomationChatPreviewPage(): JSX.Element {
  const [view, setView] = useState<View | null>(null)
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('view')
    setView(VIEWS.find((one) => one === asked) ?? 'setup')
  }, [])
  const proposals = useFakeProposalClient(PROPOSALS)
  const ready = useRunBackend(proposals ? view : null)
  useAnsweredRun(view)
  return (
    <I18nProvider initialLocale="de">
      <AppConfigProvider config={CONFIG}>
        <AutomationPreviewLinks>
          <DevRailShell projectId={PROJECT} projectName="Wohnbau Seestadt C4" pathname={`/app/projects/${PROJECT}/chat`}>
            <main className="bg-background @container/chat relative flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="automation-chat-preview">
              {ready && view && (
                <>
                  <ChatToolbar sessionTitle={view === 'setup' ? 'Automatisierung einrichten' : TITLE} conversationId={null} currentUserId={ME} />
                  <div className={`${THREAD_COLUMN} flex flex-1 flex-col gap-4 px-4 pb-8 pt-20`}>
                    <Thread view={view} />
                  </div>
                  <InputArea isAuthenticated connectionMode="sse" canCollaborate />
                </>
              )}
            </main>
          </DevRailShell>
        </AutomationPreviewLinks>
      </AppConfigProvider>
    </I18nProvider>
  )
}
