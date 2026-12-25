'use client'

import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import type { DesignJson, DesignSystemDetail } from '@/adapters/api/design-systems-client'
import { DesignSystemProposalReceipt } from '@/features/cards/components/DesignSystemProposalPreview'
import { FileDraftCard } from '@/features/cards/components/FileDraftCard'
import { QuestionPanel } from '@/features/chat/agent-questions'
import { ProposalTransportProvider, type ProposalTransport } from '@/features/cards/hooks/proposal-transport'
import { useChatStore } from '@/features/chat/store'
import { DesignSystemEditor, LookStage } from '@/features/design-systems'
import { faceFamily } from '@/features/design-systems/drawing'
import { OfficeLookProvider } from '@/features/design-systems/office-look'
import { LookOfferOnArrival } from '@/features/chat/look-offers'
import { OFFICE_LOGO, OFFICE_LOOKS, STANDARD_LOOK } from '../_fixtures/looks'

const OFFICE = 'Atelier Nord'
const PROPOSAL_ID = '0d9a1b7e-52c4-4f7e-8a11-6f1f8c0b2a10'
const README = `# Rules
- The office name stands at the top left, in the heading typeface.
- One drawing per page, with white space around it.
- Numbers are right-aligned, with their unit in the head row.
`
const DRAFTED: DesignJson = OFFICE_LOOKS[0]
const OWN: DesignJson = { ...DRAFTED, assets: { ...DRAFTED.assets, logo: 'assets/logo.svg' } }
const LETTERHEAD = { documentId: '7c0f9c39-4a75-4b0c-9a5e-3f6f0a1d2b11', path: 'assets/logo.svg' }
const DRAFT_INPUT = { act: 'create', body: { design: OWN, readme: README, fromDocuments: [LETTERHEAD] } }

const proposal = (status: 'proposed' | 'applied') => ({
  id: PROPOSAL_ID,
  projectId: null,
  status,
  proposedByKind: 'agent',
  onBehalfOf: 'user_me',
  onBehalfOfName: 'Anna Berger',
  originConversationId: 'dev-look',
  originMessageId: 'm2',
  kind: 'operation',
  payload: { operation: 'design-system-change', input: DRAFT_INPUT, summary: 'A look' },
  targets: [],
  results: null,
  decidedBy: status === 'proposed' ? null : 'user_me',
  canDecide: status === 'proposed',
  canOnlyDismiss: false,
  createdAt: '2026-12-05T09:00:00Z',
  decidedAt: status === 'proposed' ? null : '2026-12-05T09:12:00Z',
  decidedByName: status === 'proposed' ? null : 'Anna Berger',
})

function answers(own: boolean) {
  let design = own ? OWN : STANDARD_LOOK
  let scope = own ? 'organization' : 'platform'
  const detail = (id: string): DesignSystemDetail => ({
    id,
    name: design.name,
    scope,
    revision: 'r',
    design: id === 'platform-default' ? STANDARD_LOOK : design,
    readme: '',
    manifest: { fonts: [] },
    files: [],
  })
  return async (url: string, init?: RequestInit): Promise<Response | null> => {
    const method = init?.method ?? 'GET'
    if (url.startsWith('/api/design-systems/resolved'))
      return Response.json({
        designSystem: { ...detail(scope === 'platform' ? 'platform-default' : 'own'), projectId: null },
      })
    if (url === '/api/design-systems' && method === 'POST') {
      scope = 'organization'
      design = { ...design, name: OFFICE }
      return Response.json({ designSystem: detail('own') })
    }
    if (url.includes('?path=assets')) return new Response(OFFICE_LOGO)
    if (url.startsWith('/api/design-systems/')) {
      if (method === 'PATCH') design = (JSON.parse(String(init?.body)) as { design: DesignJson }).design
      return Response.json({ designSystem: detail(url.split(/[/?]/)[3] ?? 'own') })
    }
    return null
  }
}

const transportOf = (status: 'proposed' | 'applied'): ProposalTransport => {
  const answer = async (next: 'proposed' | 'applied') => ({ proposal: proposal(next) }) as never
  return { get: () => answer(status), apply: () => answer('applied'), dismiss: () => answer('proposed'), live: false }
}
const PENDING = transportOf('proposed')
const APPLIED = transportOf('applied')

const VIEWS: Readonly<Record<string, () => ReactNode>> = {
  looks: () => [STANDARD_LOOK, ...OFFICE_LOOKS].map((design) => <LookStage key={design.name} design={design} />),
  page: () => <DesignSystemEditor canManage designsInChat />,
  byHand: () => <DesignSystemEditor canManage designsInChat={false} />,
  reader: () => <DesignSystemEditor canManage={false} designsInChat />,
  own: () => <DesignSystemEditor canManage designsInChat />,
  draft: () => (
    <DesignSystemProposalReceipt proposalId={PROPOSAL_ID} title="A look" operation="design-system-change" input={DRAFT_INPUT} />
  ),
  applied: () => (
    <DesignSystemProposalReceipt proposalId={PROPOSAL_ID} title="A look" operation="design-system-change" input={DRAFT_INPUT} />
  ),
  arrival: () => <LookOfferOnArrival />,
  file: () => (
    <FileDraftCard
      title="Preliminary design report"
      path="/drafts/Preliminary-design-report.docx"
      bytes={84_200}
      version={1}
      messageId="m1"
      cardKey="document_draft-0"
      urls={{ view: '#', download: '#' } as never}
    />
  ),
  question: () => <Asked />,
}

function Asked(): ReactNode {
  const [picked, setPicked] = useState<string[]>([])
  return (
    <div className="bg-card rounded-xl px-4 pt-2.5 pb-3 shadow-sm">
      <QuestionPanel
        questions={{
          id: 'q',
          at: 0,
          total: 1,
          files: [],
          draft: { picked },
          asked: {
            question: 'Which one feels like you?',
            options: [
              { label: 'Clear and direct', description: 'Black on white, one red', colors: ['#ffffff', '#14120f', '#d13a1e'], face: 'Archivo' },
              { label: 'Calm and warm', description: 'Off-white paper, deep green', colors: ['#fbf9f4', '#23302a', '#1f6b52'], face: 'Source Serif 4' },
              { label: 'Classic', description: 'A book face, dark blue', colors: ['#ffffff', '#1b2a41', '#1b2a41'], face: 'EB Garamond' },
            ],
          },
        } as never}
        office={{ name: 'Atelier Nord', familyOf: faceFamily }}
        onPick={(option) => setPicked([option])}
        onGoTo={() => undefined}
        onSkipRest={() => undefined}
        onFiles={() => undefined}
      />
      <p className="text-muted-foreground px-1 pt-2 text-sm">Something else</p>
    </div>
  )
}

function View(): ReactNode {
  const view = useSearchParams().get('view') ?? 'looks'
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const original = window.fetch
    const answer = answers(view === 'own')
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      (await answer(input instanceof Request ? input.url : String(input), init)) ?? original(input, init)) as typeof fetch
    useChatStore.setState({
      projectId: null,
      currentConversation: {
        id: 'dev-look',
        messages: [
          {
            id: 'm1',
            cards: [{ type: 'document_draft', title: 'Preliminary design report', path: '/drafts/Preliminary-design-report.docx' }],
          },
        ],
      } as never,
    })
    setReady(true)
    return () => {
      window.fetch = original
    }
  }, [view])
  const wide = ['page', 'byHand', 'reader', 'own'].includes(view)
  return (
    <OfficeLookProvider officeName={OFFICE} rights={{ canManage: true, designsInChat: view !== 'byHand', holder: 'dev:look' }}>
      <main className={`mx-auto flex flex-col gap-8 p-8 max-sm:p-4 ${wide ? 'max-w-5xl' : 'max-w-[44rem]'}`}>
        <ProposalTransportProvider value={view === 'applied' ? APPLIED : PENDING}>
          {ready ? VIEWS[view]?.() : null}
        </ProposalTransportProvider>
      </main>
    </OfficeLookProvider>
  )
}

export default function OfficeLookPage() {
  return (
    <Suspense>
      <View />
    </Suspense>
  )
}
