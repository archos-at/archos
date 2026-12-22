'use client'

import { useMemo, type JSX, type ReactNode } from 'react'
import {
  ProposalTransportProvider,
  type ProposalTransport,
} from '@/features/cards/hooks/proposal-transport'
import { OperationProposalReceipt } from '@/features/cards/components/operation-receipts'
import { CadClientProvider } from '@/features/cad'
import type { CadChangeView } from '@/lib/cad/wire'
import type { ProposedChangeStatus, ProposedChangeView } from '@/lib/proposals/types'
import { change, fakeCadClient, MIXED_ROWS, PROJECT_ID, SCENES } from '../_fixtures/cad'
import { CadFrame } from '../_fixtures/cad-frame'

interface Shown {
  name: string
  change: CadChangeView
  decided: ProposedChangeStatus
}

const SHOWN: Shown[] = [
  { name: 'proposed', change: change('previewed'), decided: 'proposed' },
  {
    name: 'proposed-large',
    change: change('previewed', {
      id: 'large',
      changes: MIXED_ROWS,
      title: 'Brand- und Schallschutz der Innenbauteile ergänzen',
    }),
    decided: 'proposed',
  },
  {
    name: 'proposed-empty',
    change: change('previewed', { id: 'empty', changes: [] }),
    decided: 'proposed',
  },
  { name: 'applying', change: change('applying'), decided: 'applied' },
  { name: 'applied', change: change('applied'), decided: 'applied' },
  {
    name: 'applied-partly-confirmed',
    change: change('applied', {
      id: 'partly',
      outcome: {
        verified: 3,
        unverified: 2,
        undoName: 'Feuerwiderstand der Trennwände auf EI 90 setzen',
      },
    }),
    decided: 'applied',
  },
  { name: 'refused-drift', change: change('refused'), decided: 'applied' },
  {
    name: 'refused-other',
    change: change('refused', {
      id: 'reserved',
      outcome: { error: { code: 'refused', message: 'x', changed: 'none' } },
    }),
    decided: 'applied',
  },
  { name: 'unknown', change: change('unknown'), decided: 'applied' },
  { name: 'never-reached', change: change('previewed', { id: 'never' }), decided: 'failed' },
  { name: 'dismissed', change: change('previewed', { id: 'dismissed' }), decided: 'dismissed' },
]

const proposalOf = ({ change: { id, title }, decided }: Shown): ProposedChangeView =>
  ({
    id: `proposal-${id}`,
    kind: 'operation',
    projectId: PROJECT_ID,
    status: decided,
    canDecide: decided === 'proposed',
    payload: {
      operation: 'cad-change-apply',
      input: { params: { id: PROJECT_ID, changeId: id } },
      summary: title,
    },
    results: null,
    decidedAt: decided === 'proposed' ? null : new Date().toISOString(),
    decidedByName: decided === 'proposed' ? null : 'Anna Berger',
  }) as unknown as ProposedChangeView

function transportFor(shown: readonly Shown[]): ProposalTransport {
  const held = new Map(shown.map((entry) => [`proposal-${entry.change.id}`, proposalOf(entry)]))
  const decide = (id: string, status: ProposedChangeStatus) => {
    const proposal = {
      ...held.get(id),
      status,
      canDecide: false,
      decidedAt: new Date().toISOString(),
    } as ProposedChangeView
    held.set(id, proposal)
    return new Promise<{ proposal: ProposedChangeView }>((resolve) =>
      setTimeout(() => resolve({ proposal }), 1_000)
    )
  }
  return {
    live: false,
    get: (id) => Promise.resolve({ proposal: held.get(id) as ProposedChangeView }),
    apply: (id) => decide(id, 'applied'),
    dismiss: (id) => decide(id, 'dismissed'),
  }
}

export function CadChangePreview(): JSX.Element {
  const client = useMemo(
    () =>
      fakeCadClient(
        SCENES.linked,
        SHOWN.map((entry) => entry.change)
      ),
    []
  )
  const transport = useMemo(() => transportFor(SHOWN), [])
  return (
    <CadFrame>
      <CadClientProvider value={client}>
        <ProposalTransportProvider value={transport}>
          <main className="bg-background flex min-h-dvh flex-col gap-8 px-4 py-6">
            {SHOWN.map((entry) => (
              <State key={entry.name} name={entry.name}>
                <OperationProposalReceipt
                  proposalId={`proposal-${entry.change.id}`}
                  title={entry.change.title}
                  operation="cad-change-apply"
                  input={{ params: { id: PROJECT_ID, changeId: entry.change.id } }}
                />
              </State>
            ))}
          </main>
        </ProposalTransportProvider>
      </CadClientProvider>
    </CadFrame>
  )
}

const State = ({ name, children }: { name: string; children: ReactNode }): JSX.Element => (
  <section className="flex max-w-xl flex-col gap-2" data-testid={`state-${name}`}>
    <h2 className="text-muted-foreground text-xs">{name}</h2>
    {children}
  </section>
)
