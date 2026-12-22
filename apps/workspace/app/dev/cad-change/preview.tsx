'use client'

import { useMemo, type JSX, type ReactNode } from 'react'
import { ProposalTransportProvider } from '@/features/cards/hooks/proposal-transport'
import { OperationProposalReceipt } from '@/features/cards/components/operation-receipts'
import { CadClientProvider } from '@/features/cad'
import { change, fakeCadClient, MIXED_ROWS, PROJECT_ID, SCENES } from '../_fixtures/cad'
import { proposalIdOf, transportFor, type DecidedChange } from '../_fixtures/cad-proposals'
import { CadFrame } from '../_fixtures/cad-frame'

const SHOWN: (DecidedChange & { name: string })[] = [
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
                  proposalId={proposalIdOf(entry.change)}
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
