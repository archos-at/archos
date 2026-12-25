'use client'

import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { IfcCompliancePanel } from '@/features/bim/components/ifc-compliance-panel'
import { missingPropertyShoppingList } from '@/lib/bim/reading-summary'
import type { BimReadElement } from '@/lib/bim/reading-types'
import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'

const element = (globalId: string, name: string, storeyName: string): BimReadElement => ({ globalId, name, storeyName })

const group = (reading: string, ...elements: BimReadElement[]) => ({ reading, total: elements.length, elements })

const subject = (fields: Pick<BimConfirmedReadings, 'ruleId' | 'titleDe'> & Partial<BimConfirmedReadings>): BimConfirmedReadings => ({
  confirmation: null,
  confirmationStale: false,
  read: 0,
  unread: 0,
  readings: [],
  unknowns: [],
  truncated: false,
  missing: [],
  ...fields,
})

const SUBJECTS: BimConfirmedReadings[] = [
  subject({
    ruleId: 'oib4-stair-rise-run-ratio',
    titleDe: 'Treppen: Steigung und Auftritt',
    read: 2,
    readings: [group('Steigung 17,5 cm, Auftritt 28,0 cm, 2h + b = 63,0 cm', element('1sTvXnbbzCWw8lcMd1dR4o', 'Stiege 1', 'Erdgeschoß'), element('2sTvXnbbzCWw8lcMd1dR4o', 'Stiege 1', '1. Obergeschoß'))],
  }),
  subject({
    ruleId: 'oib4-door-clear-width',
    titleDe: 'Türen: lichte Durchgangsbreite',
    read: 5,
    readings: [
      group('Lichte Durchgangsbreite 0,70 m', element('1kTvXnbbzCWw8lcMd1dR4o', 'T-14 Abstellraum', 'Erdgeschoß')),
      group('Lichte Durchgangsbreite 0,80 m', element('1kTvXnbbzCWw8lcMd1dR5o', 'T-01', 'Erdgeschoß'), element('1kTvXnbbzCWw8lcMd1dR6o', 'T-02', '1. Obergeschoß'), element('1kTvXnbbzCWw8lcMd1dR7o', 'T-03', '1. Obergeschoß')),
      group('Lichte Durchgangsbreite 0,90 m', element('1kTvXnbbzCWw8lcMd1dR8o', 'T-10 Hauseingang', 'Erdgeschoß')),
    ],
  }),
  subject({
    ruleId: 'oib3-room-height',
    titleDe: 'Aufenthaltsräume: lichte Raumhöhe',
    read: 3,
    unread: 1,
    readings: [
      group('Lichte Raumhöhe 2,42 m', element('4pXvXnbbzCWw8lcMd1dR5a', 'Schlafen', '3. Obergeschoß')),
      group('Lichte Raumhöhe 2,60 m', element('4pXvXnbbzCWw8lcMd1dR5b', 'Wohnen', '3. Obergeschoß'), element('4pXvXnbbzCWw8lcMd1dR5c', 'Wohnen', '2. Obergeschoß')),
    ],
    unknowns: [{ ...element('4pXvXnbbzCWw8lcMd1dR5t', 'Kind 2', 'Dachgeschoß'), reading: 'Keine Raumhöhe im Modell veröffentlicht' }],
    missing: [{ path: 'Qto_SpaceBaseQuantities.FinishCeilingHeight', elements: 1 }],
  }),
  subject({
    ruleId: 'oib2-fire-resistance-load-bearing',
    titleDe: 'Tragende Bauteile: Feuerwiderstand',
    unread: 2,
    unknowns: [
      { ...element('2mUvXnbbzCWw8lcMd1dR7q', 'AW 38 Nord', 'Erdgeschoß'), reading: 'Kein Feuerwiderstand am Bauteil hinterlegt' },
      { ...element('3nWvXnbbzCWw8lcMd1dR2p', 'IW 20 Stiegenhaus', '1. Obergeschoß'), reading: 'Kein Feuerwiderstand am Bauteil hinterlegt' },
    ],
    missing: [{ path: 'Pset_WallCommon.FireRating', elements: 2 }],
  }),
  subject({
    ruleId: 'oib6-u-value-external-wall',
    titleDe: 'Außenwände: Wärmedurchgangskoeffizient',
    read: 1,
    readings: [group('U = 0,18 W/m²K', element('5qWvXnbbzCWw8lcMd1dR2p', 'AW 38 Süd', 'Erdgeschoß'))],
  }),
  subject({ ruleId: 'oib5-sound-insulation-declared', titleDe: 'Trennbauteile: Schalldämm-Maß' }),
]

export default function BimCompliancePreviewPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <div data-testid="bim-compliance-preview" className="bg-background text-foreground min-h-dvh p-6">
      <div className="mx-auto max-w-[820px]">
        <IfcCompliancePanel
          rules={SUBJECTS}
          shoppingList={missingPropertyShoppingList(SUBJECTS)}
          isLoading={false}
          error={null}
          onShowElements={() => undefined}
          confirmationsFailed={false}
          onRetryConfirmations={() => undefined}
          askHref="/app/projects/p1/chat?ask=x"
          bcfHref="/api/projects/p1/bim/checks/export?modelId=m1"
        />

      </div>
    </div>
  )
}
