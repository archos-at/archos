import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  IfcElementTable,
  IfcModelHealthPanel,
  IfcModelOverview,
  IfcPropertyPanel,
  IfcSpatialTree,
} from './ifc-model-explorer'
import { IfcModelCompare } from './ifc-model-compare'
import { ERROR_FREE_MINIMUM_SCORE, healthScore } from '@/lib/bim/health-score'
import type { BimModelSummary } from '@/lib/bim/types'
import type { BimHealth, BimIssue } from '@/lib/bim/validate'
import type { BimViewerElement } from '../lib/model-index'

const SUMMARY: BimModelSummary = {
  schema: 'IFC4',
  header: {
    name: 'haus-a.ifc',
    timeStamp: '2026-02-03T10:00:00',
    author: ['A. Muster'],
    organization: ['Musterbuero ZT GmbH'],
    preprocessorVersion: 'Fixture Exporter',
    originatingSystem: 'Revit 2026',
    description: [],
  },
  units: {
    length: { symbol: 'mm', siScale: 0.001 },
    area: { symbol: 'm²', siScale: 1 },
    volume: { symbol: 'm³', siScale: 1 },
  },
  projectName: 'Wohnhaus Beispielgasse',
  siteName: 'Grundstueck 12',
  buildingNames: ['Haus A'],
  storeys: [
    { globalId: 'g-eg', expressId: 16, name: 'Erdgeschoss', elevation: 0, elementCount: 3 },
    { globalId: 'g-og', expressId: 17, name: 'Obergeschoss', elevation: 3, elementCount: 1 },
  ],
  spatial: {
    globalId: 'g-project',
    expressId: 13,
    ifcType: 'IfcProject',
    name: 'Wohnhaus Beispielgasse',
    elevation: null,
    elementCount: 0,
    children: [
      {
        globalId: 'g-eg',
        expressId: 16,
        ifcType: 'IfcBuildingStorey',
        name: 'Erdgeschoss',
        elevation: 0,
        elementCount: 3,
        children: [],
      },
      {
        globalId: 'g-og',
        expressId: 17,
        ifcType: 'IfcBuildingStorey',
        name: 'Obergeschoss',
        elevation: 3,
        elementCount: 1,
        children: [],
      },
    ],
  },
  typeCounts: { IfcWall: 3, IfcSpace: 1 },
  propertySetNames: ['Pset_WallCommon'],
  quantitySetNames: ['Qto_WallBaseQuantities'],
  materialNames: ['Stahlbeton'],
  totals: { entities: 116, elements: 4, spaces: 1, storeys: 2 },
  quantityTotals: { netFloorAreaM2: 69, grossFloorAreaM2: 74.2, netVolumeM3: 80 },
  health: { score: 100, totals: { error: 0, warning: 0, info: 0 }, issues: [] },
  parseMs: 21,
  fileSizeBytes: 8439,
  truncatedAt: null,
}

const ELEMENTS: BimViewerElement[] = [
  { globalId: 'g-w1', expressId: 21, ifcType: 'IfcWall', name: 'Aussenwand Nord', storeyName: 'Erdgeschoss' },
  { globalId: 'g-w2', expressId: 22, ifcType: 'IfcWall', name: 'Innenwand EG', storeyName: 'Erdgeschoss' },
  { globalId: 'g-w3', expressId: 24, ifcType: 'IfcWall', name: 'Aussenwand OG', storeyName: 'Obergeschoss' },
  { globalId: 'g-s1', expressId: 36, ifcType: 'IfcSpace', name: 'Wohnzimmer', storeyName: 'Erdgeschoss' },
]

describe('IfcModelOverview', () => {
  it('states the building totals with the model’s own units', () => {
    render(<IfcModelOverview summary={SUMMARY} filename="haus-a.ifc" />)
    expect(screen.getByText('69 m²')).toBeInTheDocument()
    expect(screen.getByText('74.2 m²')).toBeInTheDocument()
    expect(screen.getByText('80 m³')).toBeInTheDocument()
  })

  it('distinguishes an absent quantity from a zero one', () => {
    const withoutVolume = {
      ...SUMMARY,
      quantityTotals: { ...SUMMARY.quantityTotals, netVolumeM3: null },
    }
    render(<IfcModelOverview summary={withoutVolume} filename="haus-a.ifc" />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByText('0 m³')).not.toBeInTheDocument()
  })
})

describe('IfcSpatialTree', () => {
  it('lists the storeys with their elevations and counts', () => {
    render(<IfcSpatialTree summary={SUMMARY} selectedStorey={null} onSelectStorey={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Erdgeschoss/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Obergeschoss.*\+3 m/ })).toBeInTheDocument()
  })

  it('does not offer a non-storey node as a filter', () => {
    render(<IfcSpatialTree summary={SUMMARY} selectedStorey={null} onSelectStorey={vi.fn()} />)
    expect(screen.getByRole('button', { name: /Wohnhaus Beispielgasse/ })).toBeDisabled()
  })
})

describe('IfcElementTable — an empty table has three different reasons', () => {
  it('does not blame the reader\u2019s filter while the walk is still running', () => {
    render(
      <IfcElementTable
        elements={[]}
        isLoading
        storeyFilter={null}
        selectedGlobalId={null}
        onSelect={vi.fn()}
      />
    )
    expect(screen.queryByText(/no element matches/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/0 of 0 matches/i)).not.toBeInTheDocument()
  })

  it('says the walk failed, and offers to run it again', () => {
    const onRetry = vi.fn()
    render(
      <IfcElementTable
        elements={[]}
        error
        onRetry={onRetry}
        storeyFilter={null}
        selectedGlobalId={null}
        onSelect={vi.fn()}
      />
    )
    expect(screen.getByText(/element list could not be loaded/i)).toBeInTheDocument()
    expect(screen.queryByText(/no element matches/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('still blames the filter when the filter really is the reason', () => {
    render(
      <IfcElementTable
        elements={ELEMENTS}
        storeyFilter="Ein Geschoss das es nicht gibt"
        selectedGlobalId={null}
        onSelect={vi.fn()}
      />
    )
    expect(screen.getByText(/no element matches/i)).toBeInTheDocument()
  })
})

describe('IfcElementTable', () => {

  it('narrows to the storey the tree selected', () => {
    render(
      <IfcElementTable
        elements={ELEMENTS}
        storeyFilter="Obergeschoss"
        selectedGlobalId={null}
        onSelect={vi.fn()}
      />
    )
    expect(screen.getByText('1 of 1 match')).toBeInTheDocument()
    expect(screen.getByText('Aussenwand OG')).toBeInTheDocument()
    expect(screen.queryByText('Innenwand EG')).not.toBeInTheDocument()
  })

  it('searches by name', async () => {
    render(
      <IfcElementTable elements={ELEMENTS} storeyFilter={null} selectedGlobalId={null} onSelect={vi.fn()} />
    )
    await userEvent.type(screen.getByLabelText('Search by name, tag or GlobalId…'), 'innen')
    expect(screen.getByText('Innenwand EG')).toBeInTheDocument()
    expect(screen.queryByText('Aussenwand Nord')).not.toBeInTheDocument()
  })

  it('filters by IFC type', async () => {
    render(
      <IfcElementTable elements={ELEMENTS} storeyFilter={null} selectedGlobalId={null} onSelect={vi.fn()} />
    )
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'IfcSpace')
    expect(screen.getByText('Wohnzimmer')).toBeInTheDocument()
    expect(screen.queryByText('Aussenwand Nord')).not.toBeInTheDocument()
  })
})

describe('IfcPropertyPanel', () => {

  it('reports a load failure instead of an empty panel', () => {
    render(<IfcPropertyPanel element={null} isLoading={false} error="load-failed" />)
    expect(screen.getByText('The element could not be loaded.')).toBeInTheDocument()
  })
})

describe('IfcModelHealthPanel', () => {
  const ISSUES: BimIssue[] = [
    {
      rule: 'complete-no-classifications',
      stage: 'complete',
      severity: 'info',
      count: 175,
      total: 175,
      sampleGlobalIds: [],
      detail: null,
    },
    {
      rule: 'properties-missing-common-pset',
      stage: 'properties',
      severity: 'warning',
      count: 11,
      total: 64,
      sampleGlobalIds: ['g-w3'],
      detail: 'IfcWall · Pset_WallCommon',
    },
    {
      rule: 'spatial-orphan-elements',
      stage: 'spatial',
      severity: 'error',
      count: 6,
      total: 175,
      sampleGlobalIds: ['g-w4'],
      detail: null,
    },
  ]
  const HEALTH: BimHealth = {
    score: healthScore(ISSUES),
    totals: { error: 1, warning: 1, info: 1 },
    issues: ISSUES,
  }

  it('leads with the error, whatever order the rules ran in', () => {
    render(<IfcModelHealthPanel health={HEALTH} />)
    const items = screen.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Elements in no storey')
  })

  it('hides notes in the compact variant but never the error', () => {
    render(<IfcModelHealthPanel health={HEALTH} compact />)
    expect(screen.getByText('Elements in no storey — missing from every per-storey figure')).toBeInTheDocument()
    expect(screen.queryByText('No element carries a classification')).not.toBeInTheDocument()
  })

  it('explains beside the score what falling below the error-free minimum means', () => {
    render(<IfcModelHealthPanel health={HEALTH} />)
    expect(HEALTH.score).toBeLessThan(ERROR_FREE_MINIMUM_SCORE)
    expect(screen.getByText(`Model quality ${HEALTH.score}/100`)).toBeInTheDocument()
    expect(
      screen.getByText(`Below ${ERROR_FREE_MINIMUM_SCORE} points at least one error is open.`, { exact: false })
    ).toBeInTheDocument()
  })

  it('explains no deduction for a model without findings', () => {
    render(<IfcModelHealthPanel health={{ score: 100, totals: { error: 0, warning: 0, info: 0 }, issues: [] }} />)
    expect(screen.getByText('Model quality 100/100')).toBeInTheDocument()
    expect(screen.queryByText('at least one error is open', { exact: false })).not.toBeInTheDocument()
  })
})

describe('IfcModelCompare', () => {
  const CANDIDATES = [
    {
      id: 'model-v1',
      documentId: 'doc-v1',
      projectId: 'p1',
      filename: 'haus-a-v1.ifc',
      displayName: null,
      status: 'ready' as const,
      schemaVersion: 'IFC4',
      elementCount: 40,
      errorMessage: null,
      summary: null,
      extractedAt: null,
      newerVersion: null,
      updatedAt: '2026-01-08T09:00:00.000Z',
    },
  ]

  it('warns instead of reassuring when a side was capped', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          comparison: {
            added: [],
            removed: [],
            changed: [],
            unchangedCount: 20_000,
            counts: { added: 0, removed: 0, changed: 0 },
            totals: { base: 20_000, revision: 20_000 },
            truncated: true,
          },
        }),
      }))
    )

    render(<IfcModelCompare modelId="model-v2" candidates={CANDIDATES} />)
    await userEvent.click(screen.getByRole('button', { name: 'Compare' }))

    expect(await screen.findByText(/comparison may be incomplete/)).toBeInTheDocument()
    expect(screen.getByText('No differences between these two revisions.')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})
