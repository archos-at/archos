'use client'

import type { JSX } from 'react'
import { useSearchParams } from 'next/navigation'
import { PageHeader } from '@/components/ui/page-header'
import { OfficeComputersCard, OfficeCopiesCard, OfficeCopyingProvider, OfficeRolloutCard } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import type { ProviderKeeping } from '@/lib/model-config/provider-keeping'
import { CadFrame } from '../_fixtures/cad-frame'
import { INSTALLERS } from '../_fixtures/cad'
import { fakeOfficeCadClient } from '../_fixtures/office-cad'

const full = fakeOfficeCadClient()
const empty = fakeOfficeCadClient(true)

/** `?as=member` for somebody who manages nobody, `?as=empty` for an office that has not begun, `?check=failed` when the providers cannot be checked. */
export function OfficeCadPreview(): JSX.Element {
  const params = useSearchParams()
  const as = params?.get('as')
  const keeping: ProviderKeeping = params?.get('check') === 'failed' ? { kind: 'models-unchecked' } : { kind: 'met' }
  const client = as === 'empty' ? empty : full
  return (
    <CadFrame>
      <main className="bg-background flex min-h-dvh max-w-4xl flex-col gap-6 px-4 py-6">
        <Heading />
        <OfficeCopyingProvider initial={{ on: true, choice: { kind: 'default' } }} canEdit={as !== 'member'} save={(on) => Promise.resolve({ on, choice: { kind: 'recorded', at: new Date().toISOString(), by: 'Anna Erste' } })}>
          <OfficeRolloutCard installers={INSTALLERS.slice(0, 1)} facts={{ storedIn: 'Österreich (Wien)', keeping, models: { makers: [{ company: 'Anthropic', seatCountryId: 'US' }, { company: 'OpenAI', seatCountryId: 'US' }], modelsWithoutMaker: [] }, gateway: { company: 'OpenRouter, Inc.', seatCountryId: 'US' } }} />
          <OfficeComputersCard seesAll={as !== 'member'} client={client} />
          <OfficeCopiesCard storedIn="Österreich (Wien)" client={client} />
        </OfficeCopyingProvider>
      </main>
    </CadFrame>
  )
}

function Heading(): JSX.Element {
  const t = useTranslations(organizationCopy)
  return <PageHeader title={t('sections.cad.title')} subtitle={t('sections.cad.subtitle')} />
}
