'use client'

import type { JSX } from 'react'
import { CadClientProvider, CadConnectionCard } from '@/features/cad'
import { device, fakeCadClient, connection, INSTALLERS, model, pausedBy, sharedModel, standing, type CadScene } from '../_fixtures/cad'
import { CadFrame } from '../_fixtures/cad-frame'

const LAPTOP = device({
  id: 'device-2',
  name: 'MacBook Anna',
  model: 'Apple MacBook Pro',
  platform: 'macos',
  live: false,
  lastSeenAt: new Date(Date.now() - 86_400_000).toISOString(),
})

const STATES: Record<string, CadScene> = {
  'two-machines': { connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [device(), LAPTOP], models: [] } },
  sharing: { connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [device()], models: [model()] }, shared: [sharedModel()] },
  'sharing-asks': { connection: connection({ models: [model({ linkedModelId: null, shares: null })] }) },
  'sharing-paused': {
    connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [device()], models: [model()] },
    shared: [sharedModel({ standing: standing({ copying: pausedBy('Anna Berger', 30) }), current: false })],
  },
  trouble: { connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [device({ problems: [{ reason: 'not_answering', message: 'x' }] })], models: [] } },
  none: { connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [], models: [] } },
  'none-no-file': { connection: { sharesModels: true, officeReports: 'on', installers: [], devices: [], models: [] } },
  loading: { connection: 'loading' },
  failed: { connection: 'failed' },
}

const CLIENTS = Object.entries(STATES).map(([name, scene]) => ({
  name,
  client: fakeCadClient(scene),
}))

export function CadConnectionPreview(): JSX.Element {
  return (
    <CadFrame>
      <main className="bg-background flex min-h-dvh flex-col gap-8 px-4 py-6">
        {CLIENTS.map(({ name, client }) => (
          <section
            key={name}
            className="flex max-w-2xl flex-col gap-2"
            data-testid={`state-${name}`}
          >
            <h2 className="text-muted-foreground text-xs">{name}</h2>
            <CadClientProvider value={client}>
              <CadConnectionCard managesOffice />
            </CadClientProvider>
          </section>
        ))}
      </main>
    </CadFrame>
  )
}
