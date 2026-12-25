import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { BimRuleResult } from '@/lib/bim/rules'
import { ModelAdvancedSheet, type ModelAdvancedSheetProps } from './model-advanced-sheet'
import { model } from './model-view.fixtures'

const RULE: BimRuleResult = {
  ruleId: 'oib2-fire-resistance-load-bearing',
  richtlinie: 'OIB 2',
  clause: '3',
  titleDe: 'Tragende Bauteile — Feuerwiderstand',
  thresholdDe: 'Feuerwiderstand nach Gebäudeklasse',
  applicable: true,
  passed: 0,
  failed: 0,
  undecidable: 1,
  failures: [],
  unknowns: [],
  truncated: false,
  missing: [],
}

const SIGNED = {
  ruleId: RULE.ruleId,
  modelId: 'm-1',
  confirmedBy: 'user_01HZ',
  confirmedByName: 'Anna Muster',
  note: null,
  confirmedAt: '2026-03-02T09:00:00.000Z',
}

const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response

const served = { signOffs: () => answer({ confirmations: [SIGNED] }) }

const fetchMock = vi.fn(async (input: string, _init?: RequestInit): Promise<Response> => {
  if (input.endsWith('/bim/checks')) return served.signOffs()
  if (input.endsWith('/query')) return answer({ compliance: [RULE] })
  return answer({ facts: {} })
})

beforeEach(() => {
  vi.clearAllMocks()
  served.signOffs = () => answer({ confirmations: [SIGNED] })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function sheet(overrides: Partial<ModelAdvancedSheetProps> = {}) {
  return (
    <ModelAdvancedSheet
      open
      onClose={vi.fn()}
      projectId="p1"
      model={model()}
      models={[model()]}
      elements={[]}
      tab="compliance"
      onTabChange={vi.fn()}
      storey={null}
      onSelectStorey={vi.fn()}
      selectedGlobalId={null}
      onSelectElement={vi.fn()}
      onShowElements={vi.fn()}
      onOpenModel={vi.fn()}
      {...overrides}
    />
  )
}

describe('ModelAdvancedSheet — signed rules', () => {
  it('says that the signatures could not be read, takes no new one over them, and reads them again', async () => {
    served.signOffs = () => answer({}, 500)
    render(sheet())

    expect(await screen.findByText(/confirmations recorded for this project could not be read/)).toBeInTheDocument()
    expect(await screen.findByText(RULE.titleDe)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm manually' })).not.toBeInTheDocument()

    served.signOffs = () => answer({ confirmations: [SIGNED] })
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Confirmed by Anna Muster/)).toBeInTheDocument()
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument()
  })
})
