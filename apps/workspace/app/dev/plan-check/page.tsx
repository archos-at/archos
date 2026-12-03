'use client'

import { useMemo, useState, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { PageRegionThumbnail } from '@/features/knowledge'
import { PlanCheckCard, PlanCheckDialog, PlanCheckPage } from '@/features/plan-checks'
import { FIXTURE_CHECK, FIXTURE_DOCUMENT, FIXTURE_PROJECT, finishedPlanCheckFixture, planCheckFixture } from '@/features/plan-checks/fixtures'
import { PlanCheckRequestError, type PlanCheckClient } from '@/lib/plan-checks/client'
import type { PlanCheckView } from '@/lib/plan-checks/wire'
import { planSheetPdf } from '../_fixtures/plan-sheet-pdf'

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __planCheckSheetShim?: boolean }
  if (!w.__planCheckSheetShim) {
    w.__planCheckSheetShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (/\/api\/documents\/[^/?]+\/file(\?|$)/.test(url)) {
        return new Response(planSheetPdf('EG Grundriss', 2), { headers: { 'content-type': 'application/pdf' } })
      }
      return real(input, init)
    }
  }
}

const running = (): PlanCheckView =>
  planCheckFixture({
    status: 'running',
    confirmedBy: 'user_anna',
    conversationId: 's_preview',
    startedAt: '2026-12-02T09:01:00.000Z',
    progress: { done: 1, total: 2 },
    points: [
      { id: '00000000-0000-4000-8000-0000000000f1', position: 1, text: 'Room areas against the room schedule', outcome: 'checked', reason: null },
      { id: '00000000-0000-4000-8000-0000000000f2', position: 2, text: 'Usable areas per unit match', outcome: 'planned', reason: null },
    ],
    coverage: { checked: 1, notChecked: 0, undecidable: 0, open: 1 },
  })

const clean = (): PlanCheckView => {
  const done = finishedPlanCheckFixture()
  return {
    ...done,
    summary: 'Every room area matches the room schedule.',
    findings: 0,
    findingList: [],
    notRaised: [],
    points: done.points.map((point) => ({ ...point, outcome: 'checked' as const, reason: null })),
    coverage: { checked: 2, notChecked: 0, undecidable: 0, open: 0 },
  }
}

const decided = (): PlanCheckView => {
  const done = finishedPlanCheckFixture()
  return { ...done, findingList: done.findingList.map((finding) => (finding.status === 'proposed' ? { ...finding, status: 'open' as const } : finding)) }
}

const cancelled = (): PlanCheckView => ({ ...running(), status: 'cancelled', finishedAt: '2026-12-02T09:04:00.000Z' })

const long = (): PlanCheckView => {
  const done = finishedPlanCheckFixture()
  return {
    ...done,
    title: 'Ground floor, first floor and basement plans of building B against the room schedule of the permit submission',
    purpose: 'Permit submission to the building authority of the City of Vienna, district 7, on 14 December',
    documents: [...done.documents, { ...done.documents[0]!, documentId: '00000000-0000-4000-8000-0000000000d3', name: 'B-UG-01 Basement floor plan, permit submission revision.pdf', role: 'subject' as const }],
    findingList: [
      ...done.findingList,
      {
        ...done.findingList[0]!,
        annotationId: '00000000-0000-4000-8000-000000000a09',
        documentId: '00000000-0000-4000-8000-0000000000d3',
        number: 12,
        region: [0.5, 0.4, 0.14, 0.1],
        body: 'Storage room U.07 reads 23.45 m² on the plan, but the room schedule lists 21.80 m² for the same room; the difference of 1.65 m² matches the shaft drawn into the room since revision C.',
      },
    ],
  }
}

const SHOWN = { planned: planCheckFixture, running, done: finishedPlanCheckFixture, decided, clean, cancelled, long, loading: null, error: null } as const
type Shown = keyof typeof SHOWN

function fakeClient(shown: Shown): PlanCheckClient {
  const make = SHOWN[shown] ?? finishedPlanCheckFixture
  return {
    list: async () => ({ checks: [], nextCursor: null }),
    get: async () => {
      if (shown === 'loading') return new Promise<PlanCheckView>(() => {})
      if (shown === 'error') throw new PlanCheckRequestError(500, null)
      return make()
    },
    create: async () => planCheckFixture(),
    update: async () => make(),
    start: async () => running(),
    cancel: async () => planCheckFixture({ status: 'cancelled' }),
  }
}

/** /dev/plan-check: the dialog, the check plan, the chat card and the check's page in each state, on fixtures. */
export default function PlanCheckPreviewPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return <PlanCheckPreview />
}

function PlanCheckPreview(): JSX.Element {
  const [shown, setShown] = useState<Shown>('done')
  const [dialog, setDialog] = useState(false)
  const client = useMemo(() => fakeClient(shown), [shown])
  const make = SHOWN[shown]
  return (
    <div className="min-h-dvh bg-background" data-testid="plan-check-preview">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-4 pt-6 md:px-8">
        {(Object.keys(SHOWN) as Shown[]).map((state) => (
          <Button key={state} size="sm" variant={state === shown ? 'default' : 'secondary'} onClick={() => setShown(state)} data-attr="dev-plan-check-state">
            {state}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => setDialog(true)} data-attr="dev-plan-check-dialog">
          dialog
        </Button>
      </div>
      <PlanCheckPage
        placePicture={({ documentId, name, page, region, revisionId, label, width, height }) => (
          <PageRegionThumbnail
            place={{ document: { id: documentId, name, shelf: 'stored' }, page, frame: 'page', region, revisionId }}
            width={width}
            maxHeight={height}
            fallback="none"
            label={label}
            className="absolute inset-0 items-center"
          />
        )}
        key={shown}
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        initial={make ? make() : null}
        client={client}
        openPlace={() => {}}
        placeOpen
      />
      <div className="mx-auto max-w-xl px-4 pb-10">
        <PlanCheckCard key={shown} projectId={FIXTURE_PROJECT} checkId={FIXTURE_CHECK} title={(make ?? finishedPlanCheckFixture)().title} client={client} />
      </div>
      <PlanCheckDialog
        open={dialog}
        onOpenChange={setDialog}
        projectId={FIXTURE_PROJECT}
        client={client}
        files={[
          { documentId: FIXTURE_DOCUMENT, name: 'Ground floor.pdf', versionNumber: 3 },
          { documentId: 'd2', name: 'Room schedule.xlsx', versionNumber: null },
        ]}
      />
    </div>
  )
}
