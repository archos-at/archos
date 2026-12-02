'use client'

import { useMemo, useState, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { PlanCheckCard, PlanCheckDialog, PlanCheckPage } from '@/features/plan-checks'
import { FIXTURE_CHECK, FIXTURE_PROJECT, finishedPlanCheckFixture, planCheckFixture } from '@/features/plan-checks/fixtures'
import type { PlanCheckClient } from '@/lib/plan-checks/client'
import type { PlanCheckView } from '@/lib/plan-checks/wire'

const running = (): PlanCheckView =>
  planCheckFixture({
    status: 'running',
    confirmedBy: 'user_anna',
    conversationId: 's_preview',
    startedAt: '2026-12-02T09:01:00.000Z',
    progress: { done: 1, total: 2 },
  })

const SHOWN = { planned: planCheckFixture, running, done: finishedPlanCheckFixture } as const
type Shown = keyof typeof SHOWN

function fakeClient(make: () => PlanCheckView): PlanCheckClient {
  return {
    list: async () => ({ checks: [], nextCursor: null }),
    get: async () => make(),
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
  const client = useMemo(() => fakeClient(SHOWN[shown]), [shown])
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
        key={shown}
        projectId={FIXTURE_PROJECT}
        checkId={FIXTURE_CHECK}
        initial={SHOWN[shown]()}
        client={client}
        openPlace={() => {}}
        placeOpen
      />
      <div className="mx-auto max-w-xl px-4 pb-10">
        <PlanCheckCard key={shown} projectId={FIXTURE_PROJECT} checkId={FIXTURE_CHECK} title={SHOWN[shown]().title} client={client} />
      </div>
      <PlanCheckDialog
        open={dialog}
        onOpenChange={setDialog}
        projectId={FIXTURE_PROJECT}
        client={client}
        files={[
          { documentId: 'd1', name: 'Ground floor.pdf', versionNumber: 3 },
          { documentId: 'd2', name: 'Room schedule.xlsx', versionNumber: null },
        ]}
      />
    </div>
  )
}
