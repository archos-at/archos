'use client'

import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { IfcCompliancePanel } from '@/features/bim/components/ifc-compliance-panel'
import type { BimRuleResult, BimRuleResultWithConfirmation } from '@/lib/bim/rules'

function rule(
  overrides: Partial<BimRuleResultWithConfirmation> & Pick<BimRuleResult, 'ruleId'>
): BimRuleResultWithConfirmation {
  return {
    confirmation: null,
    confirmationStale: false,
    richtlinie: 'OIB 2',
    clause: '3',
    titleDe: 'Tragende Bauteile — Feuerwiderstand',
    thresholdDe: 'Feuerwiderstand nach Gebäudeklasse (GK1 R 30 … GK5 REI 90)',
    applicable: true,
    passed: 0,
    failed: 0,
    undecidable: 0,
    failures: [],
    unknowns: [],
    truncated: false,
    missing: [],
    ...overrides,
  }
}

const RULES: BimRuleResultWithConfirmation[] = [
  rule({
    ruleId: 'oib4-door-clear-width',
    richtlinie: 'OIB 4',
    clause: '3',
    titleDe: 'Türen — lichte Durchgangsbreite',
    thresholdDe: 'lichte Durchgangsbreite ≥ 0,80 m',
    passed: 22,
    failed: 2,
    failures: [
      {
        globalId: '1kTvXnbbzCWw8lcMd1dR4o',
        name: 'T-14 Abstellraum',
        storeyName: 'Erdgeschoss',
        status: 'fail',
        reading: 'Breite 0,7 m — Schwellwert ≥ 0,80 m',
      },
      {
        globalId: '0RSwXnbbzCWw8lcMd1dR9z',
        name: 'T-21 Technik',
        storeyName: 'Kellergeschoss',
        status: 'fail',
        reading: 'Breite 0,75 m — Schwellwert ≥ 0,80 m',
      },
    ],
  }),
  rule({
    ruleId: 'oib4-stair-rise-run-ratio',
    richtlinie: 'OIB-Richtlinie 4, Ausgabe Mai 2023',
    clause: '3.2.1',
    titleDe: 'Treppen — Steigungsverhältnis',
    thresholdDe:
      '2h + b 59–65 cm; Haupttreppen, ausgenommen Wohnungstreppen: h ≤ 18 cm, b ≥ 27 cm; Wohnungstreppen: h ≤ 20 cm, b ≥ 24 cm; Nebentreppen: h ≤ 21 cm, b ≥ 21 cm',
    passed: 2,
    undecidable: 1,
    unknowns: [
      {
        globalId: '1kTvXnbbzCWw8lcMd1dT1a',
        name: 'Treppe Top 7',
        storeyName: '2. Obergeschoss',
        status: 'undecidable',
        reading:
          '2h + b = 63,0 cm, h = 19,0 cm, b = 25,0 cm — reicht für „Wohnungstreppen“, „Nebentreppen“, nicht für „Haupttreppen, ausgenommen Wohnungstreppen“; welcher Fall vorliegt, ist nicht angegeben',
      },
    ],
  }),
  rule({
    ruleId: 'oib2-fire-resistance-load-bearing',
    undecidable: 34,
    unknowns: [
      {
        globalId: '2mUvXnbbzCWw8lcMd1dR7q',
        name: 'AW 38 Nord',
        storeyName: 'Erdgeschoss',
        status: 'undecidable',
        reading: 'Kein Feuerwiderstand am Bauteil hinterlegt — erforderlich REI 60',
      },
      {
        globalId: '3nWvXnbbzCWw8lcMd1dR2p',
        name: 'IW 20 Stiegenhaus',
        storeyName: '1. Obergeschoss',
        status: 'undecidable',
        reading: 'Feuerwiderstand „F 90“ nicht mit REI 60 vergleichbar (andere oder unlesbare Klassifizierung) — bitte manuell prüfen',
      },
    ],
    missing: [{ path: 'Pset_WallCommon.FireRating', elements: 34 }],
  }),
  rule({
    ruleId: 'oib3-room-height',
    richtlinie: 'OIB-Richtlinie 3, Ausgabe Mai 2023',
    clause: '11.2',
    titleDe: 'Aufenthaltsräume — lichte Raumhöhe',
    thresholdDe:
      'Aufenthaltsräume von Wohnungen: lichte Raumhöhe ≥ 2,50 m; Gebäude oder Gebäudeteile mit nicht mehr als drei Wohnungen: lichte Raumhöhe ≥ 2,40 m',
    passed: 8,
    undecidable: 3,
    unknowns: [
      {
        globalId: '4pXvXnbbzCWw8lcMd1dR4s',
        name: 'Kind 1',
        storeyName: 'Dachgeschoss',
        status: 'undecidable',
        reading:
          'lichte Raumhöhe = 2,42 m — reicht für „Gebäude oder Gebäudeteile mit nicht mehr als drei Wohnungen“, nicht für „Aufenthaltsräume von Wohnungen“; welcher Fall vorliegt, ist nicht angegeben',
      },
      {
        globalId: '4pXvXnbbzCWw8lcMd1dR5t',
        name: 'Kind 2',
        storeyName: 'Dachgeschoss',
        status: 'undecidable',
        reading: 'Keine Raumhöhe im Modell veröffentlicht',
      },
    ],
    missing: [{ path: 'Qto_SpaceBaseQuantities.FinishCeilingHeight', elements: 2 }],
  }),
  rule({
    ruleId: 'oib6-u-value-external-wall',
    richtlinie: 'OIB 6',
    clause: '4.1',
    titleDe: 'Außenwände — Wärmedurchgangskoeffizient',
    thresholdDe: 'U ≤ 0,35 W/m²K',
    applicable: false,
    notApplicableReason:
      'Gebäudeklasse in den Projektangaben nicht gesetzt — die Anforderung hängt daran',
  }),
  rule({
    ruleId: 'oib5-sound-insulation-declared',
    richtlinie: 'OIB 5',
    titleDe: 'Trennbauteile — Schalldämmung deklariert',
    thresholdDe: 'bewertetes Schalldämm-Maß am Bauteil hinterlegt',
  }),
]

export default function BimCompliancePreviewPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <div data-testid="bim-compliance-preview" className="bg-background text-foreground min-h-dvh p-6">
      <div className="mx-auto max-w-[820px]">
        <IfcCompliancePanel
          rules={RULES}
          summary={{
            rulesApplicable: 5,
            rulesNotApplicable: 1,
            rulesFailing: 1,
            rulesUndecidable: 1,
            rulesPassing: 2,
            rulesEmpty: 1,
            elementsFailed: 2,
            elementsUndecidable: 36,
          }}
          shoppingList={[
            {
              path: 'Pset_WallCommon.FireRating',
              elements: 34,
              rules: ['oib2-fire-resistance-load-bearing'],
            },
            {
              path: 'Qto_SpaceBaseQuantities.FinishCeilingHeight',
              elements: 2,
              rules: ['oib3-room-height'],
            },
          ]}
          isLoading={false}
          error={null}
          onShowElements={() => undefined}
          confirmationsFailed={false}
          onRetryConfirmations={() => undefined}
          missingFacts={['buildingClass']}
          askHref="/app/projects/p1/chat?ask=x"
          bcfHref="/api/projects/p1/bim/checks/export?modelId=m1&buildingClass=4"
        />

      </div>
    </div>
  )
}
