'use client'

import { useMemo, useState, type JSX, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { CadClientProvider } from '@/features/cad'
import { OperationProposalReceipt } from '@/features/cards/components/operation-receipts'
import { ProposalTransportProvider } from '@/features/cards/hooks/proposal-transport'
import { HtmlViewAskProvider } from '@/features/html-views/view-host'
import { OfficeWorkModeCard, WorkModeSwitchView } from '@/features/work-mode'
import type { WorkModeView } from '@/lib/autonomy/wire'
import { fakeCadClient, SCENES } from '../_fixtures/cad'
import { CadFrame } from '../_fixtures/cad-frame'
import { MODE_SCENES, modeProposalId, modeTransport } from '../_fixtures/work-mode'

const SWITCHES: Readonly<Record<string, WorkModeView>> = {
  'switch-ask': { mode: 'ask', allowed: true, backToAsking: false },
  'switch-report': { mode: 'report', allowed: true, backToAsking: false },
  'switch-office-off': { mode: 'ask', allowed: false, backToAsking: false },
  'switch-back-to-asking': { mode: 'report', allowed: true, backToAsking: true },
}

/** `?only=model-` narrows to the states whose name begins so. */
export function WorkModePreview(): JSX.Element {
  const only = useSearchParams()?.get('only') ?? ''
  const { client, transport } = useMemo(
    () => ({
      client: fakeCadClient(SCENES.linked, MODE_SCENES.flatMap(({ change }) => change ?? [])),
      transport: modeTransport(),
    }),
    []
  )
  const shown = (name: string): boolean => name.startsWith(only)
  return (
    <CadFrame>
      <CadClientProvider value={client}>
        <HtmlViewAskProvider value={() => true}>
          <ProposalTransportProvider value={transport}>
            <main className="bg-background flex min-h-dvh flex-col gap-8 px-4 py-6">
              {Object.entries(SWITCHES).map(
                ([name, view]) =>
                  shown(name) && (
                    <State key={name} name={name}>
                      <Switching view={view} />
                    </State>
                  )
              )}
              {shown('office') && (
                <State name="office">
                  <OfficeWorkModeCard canEdit initial save={(on) => Promise.resolve(on)} />
                </State>
              )}
              {MODE_SCENES.filter(({ name }) => shown(name)).map(({ name, title, operation, input }) => (
                <State key={name} name={name}>
                  <OperationProposalReceipt proposalId={modeProposalId(name)} title={title} operation={operation} input={input} />
                </State>
              ))}
            </main>
          </ProposalTransportProvider>
        </HtmlViewAskProvider>
      </CadClientProvider>
    </CadFrame>
  )
}

function Switching({ view: initial }: { view: WorkModeView }): JSX.Element {
  const [view, setView] = useState(initial)
  return <WorkModeSwitchView view={view} onChoose={(mode) => setView({ ...view, mode, backToAsking: false })} className="self-start" />
}

const State = ({ name, children }: { name: string; children: ReactNode }): JSX.Element => (
  <section className="flex max-w-xl flex-col gap-2" data-testid={`state-${name}`}>
    <h2 className="text-muted-foreground text-xs">{name}</h2>
    {children}
  </section>
)
