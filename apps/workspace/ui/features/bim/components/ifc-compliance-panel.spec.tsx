import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IfcCompliancePanel } from './ifc-compliance-panel'
import { sourceOf } from './ifc-compliance-rule'
import { NO_STAGE } from '../hooks/use-model-check'
import { checkFindings } from '../lib/check-stage'
import { ruleStanding } from '../lib/rule-standing'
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

const FAILING = rule({
  ruleId: 'oib4-door-clear-width',
  richtlinie: 'OIB 4',
  clause: '3',
  titleDe: 'Türen — lichte Durchgangsbreite',
  thresholdDe: 'lichte Durchgangsbreite ≥ 0,80 m',
  passed: 12,
  failed: 2,
  failures: [
    {
      globalId: 'g-door-1',
      name: 'T-14',
      storeyName: 'Erdgeschoss',
      status: 'fail',
      reading: 'Breite 0,7 m — Schwellwert ≥ 0,80 m',
    },
    {
      globalId: 'g-door-2',
      name: 'T-15',
      storeyName: 'Erdgeschoss',
      status: 'fail',
      reading: 'Breite 0,75 m — Schwellwert ≥ 0,80 m',
    },
  ],
})

const UNDECIDABLE = rule({
  ruleId: 'oib2-fire-resistance-load-bearing',
  undecidable: 34,
  unknowns: [
    {
      globalId: 'g-wall-1',
      name: 'AW 38',
      storeyName: 'Erdgeschoss',
      status: 'undecidable',
      reading: 'Kein Feuerwiderstand am Bauteil hinterlegt — erforderlich REI 60',
    },
  ],
  missing: [{ path: 'Pset_WallCommon.FireRating', elements: 34 }],
})

const STOOD_DOWN = rule({
  ruleId: 'oib6-u-value-window',
  richtlinie: 'OIB 6',
  titleDe: 'Fenster — Wärmedurchgangskoeffizient',
  applicable: false,
  notApplicableReason: 'Gebäudeklasse in den Projektangaben nicht gesetzt',
})

const compliance = (overrides: Partial<React.ComponentProps<typeof IfcCompliancePanel>> = {}) => (
    <IfcCompliancePanel
      rules={[FAILING, UNDECIDABLE, STOOD_DOWN]}
      isLoading={false}
      error={null}
      confirmationsFailed={false}
      onRetryConfirmations={vi.fn()}
      missingFacts={[]}
      askHref="/app/projects/p1/chat?ask=x"
      bcfHref="/api/projects/p1/bim/checks/export?modelId=m1"
      {...overrides}
    />
)

const panel = (overrides?: Parameters<typeof compliance>[0]) => render(compliance(overrides))

describe('IfcCompliancePanel', () => {
  const listed = (testId: string) => within(screen.getByTestId(testId)).getAllByRole('button').filter((button) => button.dataset.rule).map((button) => button.dataset.rule)

  it('lists what needs the architect first with the first one open, and what is settled in one line each', async () => {
    const passing = rule({ ruleId: 'oib4-stair-rise-run-ratio', titleDe: 'Treppen — Steigungsverhältnis', passed: 3 })
    const empty = rule({ ruleId: 'oib5-sound-insulation-declared', titleDe: 'Trennbauteile' })
    panel({ rules: [passing, empty, STOOD_DOWN, UNDECIDABLE, FAILING] })
    expect(listed('model-check-open')).toEqual([FAILING.ruleId, UNDECIDABLE.ruleId])
    expect(listed('model-check-settled')).toEqual([passing.ruleId, STOOD_DOWN.ruleId, empty.ruleId])
    expect(screen.getByTestId('model-check-tally')).toHaveTextContent('2 open · 1 met · 2 not checked')
    expect(screen.getByText('T-14')).toBeVisible()
    expect(screen.queryByText('AW 38')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Treppen: Steigungsverhältnis/ }))
    expect(screen.getByText('Met on 3 elements')).toBeInTheDocument()
  })

  it('keeps the undecidable elements of a rule that also fails', () => {
    panel({ rules: [{ ...FAILING, undecidable: 1, unknowns: UNDECIDABLE.unknowns }] })
    expect(screen.getByRole('button', { name: /2 of 15 not met · 1 of 15 not decidable/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /AW 38/ })).toBeInTheDocument()
  })

  it('shows a measured value alone, and a reading once under the elements that share it', () => {
    const shared = 'Kein U-Wert am Bauteil hinterlegt'
    const element = (globalId: string) => ({ ...UNDECIDABLE.unknowns[0], globalId, name: globalId, reading: shared })
    panel({ rules: [{ ...FAILING, failures: [{ ...FAILING.failures[0], measured: '0,70 m' }], undecidable: 2, unknowns: [element('a'), element('b')] }] })
    expect(screen.getByText('0,70 m')).toBeInTheDocument()
    expect(screen.queryByText(FAILING.failures[0].reading)).not.toBeInTheDocument()
    expect(screen.getAllByText(`${shared}.`)).toHaveLength(1)
  })

  it('names what the model lacks only for a rule that still waits on it', () => {
    const { unmount } = panel({ rules: [UNDECIDABLE] })
    expect(screen.getByText('Pset_WallCommon.FireRating')).toBeInTheDocument()
    unmount()
    panel({ rules: [FAILING] })
    expect(screen.queryByText('Pset_WallCommon.FireRating')).not.toBeInTheDocument()
  })

  it('offers the open items as a BCF download', () => {
    panel()

    const link = screen.getByRole('link', { name: 'Export as BCF' })
    expect(link).toHaveAttribute('href', '/api/projects/p1/bim/checks/export?modelId=m1')
    expect(link).toHaveAttribute('download')
  })

  it('hides the download when the ledger has nothing to export', () => {
    panel({ rules: [STOOD_DOWN] })

    expect(screen.queryByRole('link', { name: /as BCF/ })).not.toBeInTheDocument()
  })

  it('turns the model to the open requirement, then to the element that is chosen, and walks on over the end of a requirement', async () => {
    const check = { ...NO_STAGE, show: vi.fn() }
    const { rerender } = panel({ check })
    const at = () => check.show.mock.lastCall?.map((told) => (Array.isArray(told) ? told.map(({ globalId }) => globalId) : told))
    expect(at()).toEqual([['g-door-1', 'g-door-2'], null])
    expect(screen.getByTestId('model-check-walk')).toHaveTextContent('2 not met · 1 not decidable')

    await userEvent.click(screen.getByRole('button', { name: /T-15/ }))
    expect(at()).toEqual([['g-door-1', 'g-door-2'], 'g-door-2'])

    rerender(compliance({ check: { ...check, active: check.show.mock.lastCall?.[0][1] } }))
    expect(screen.getByTestId('model-check-walk')).toHaveTextContent('2 of 3')
    await userEvent.click(screen.getByRole('button', { name: 'Next place' }))
    expect(at()).toEqual([['g-wall-1'], 'g-wall-1'])
    expect(screen.queryByText('T-14')).not.toBeInTheDocument()
  })

  it('hands the element in view on as an annotation', async () => {
    const annotate = vi.fn()
    const active = checkFindings([FAILING], { source: sourceOf, required: () => '', undecidable: '' })[0]
    panel({ check: { ...NO_STAGE, active, annotate } })
    await userEvent.click(screen.getByRole('button', { name: 'Annotation' }))
    expect(annotate.mock.lastCall?.[0].note).toMatch(/^T-14, .*: .*OIB 4.*3$/)
  })

  it('says a hint as the records word it, offers no signature and keeps it out of the export', () => {
    const hint = 'Hinweis: Schwellwerte aus Ausgabe Mai 2023; am Standort gilt Ausgabe April 2019 über StBTV'
    panel({ rules: [{ ...UNDECIDABLE, hint }], onConfirm: vi.fn() })
    expect(screen.getByText(hint)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm manually' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /BCF/ })).not.toBeInTheDocument()
  })

  it('reports a failed run instead of an empty check', () => {
    panel({ rules: null, error: 'load-failed' })
    expect(screen.getByText('The requirement check could not be run.')).toBeInTheDocument()
    expect(screen.queryByText(/no legal advice/)).not.toBeInTheDocument()
  })

  describe('human confirmations', () => {
    const CONFIRMED = rule({
      ruleId: 'oib2-fire-resistance-load-bearing',
      undecidable: 34,
      confirmation: {
        ruleId: 'oib2-fire-resistance-load-bearing',
        modelId: 'rev-3',
        confirmedBy: 'user_01HZ',
        confirmedByName: 'Anna Muster',
        note: 'Mit dem Brandschutzplaner abgeklärt.',
        confirmedAt: '2026-03-02T09:00:00.000Z',
      },
    })

    it('counts a signed rule as confirmed, never as met, and reopens it when the signature is for an older revision', () => {
      expect(ruleStanding(CONFIRMED)).toBe('confirmed')
      expect(ruleStanding({ ...CONFIRMED, failed: 1 })).toBe('confirmed')
      expect(ruleStanding({ ...CONFIRMED, confirmationStale: true })).toBe('undecidable')
    })

    it('takes the focus along when a signed rule moves to its new place', async () => {
      const open: BimRuleResultWithConfirmation = { ...CONFIRMED, confirmation: null }
      const props = { isLoading: false, error: null, confirmationsFailed: false, onRetryConfirmations: vi.fn(), missingFacts: [], askHref: null, bcfHref: null }
      function Page() {
        const [rules, setRules] = useState([open])
        return <IfcCompliancePanel {...props} rules={rules} onConfirm={async () => setRules([CONFIRMED])} />
      }
      render(<Page />)
      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      await userEvent.click(screen.getByRole('button', { name: 'Save confirmation' }))
      await waitFor(() => expect(screen.getByRole('button', { name: /Confirmed manually/ })).toHaveFocus())
    })

    it('lands the reader in the note field they just asked for', async () => {
      panel({ rules: [rule({ ruleId: 'oib2-fire-resistance-load-bearing', undecidable: 34 })], onConfirm: vi.fn() })
      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      expect(document.activeElement).toBe(screen.getByLabelText('Why this is settled (optional)'))
    })

    it('gives focus back to the button that opened the form when it is cancelled', async () => {
      panel({ rules: [rule({ ruleId: 'oib2-fire-resistance-load-bearing', undecidable: 34 })], onConfirm: vi.fn() })
      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm manually' }))
    })

    it('asks before deleting a signed record', async () => {
      const onWithdraw = vi.fn().mockResolvedValue(undefined)
      panel({ rules: [CONFIRMED], onConfirm: vi.fn(), onWithdraw })
      await userEvent.click(screen.getByRole('button', { name: /Confirmed manually/ }))

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      expect(onWithdraw).not.toHaveBeenCalled()
      expect(screen.getByText('Delete this confirmation and its note?')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      expect(onWithdraw).toHaveBeenCalledWith('oib2-fire-resistance-load-bearing')
    })

    it('lets the reader back out of the withdrawal', async () => {
      const onWithdraw = vi.fn().mockResolvedValue(undefined)
      panel({ rules: [CONFIRMED], onConfirm: vi.fn(), onWithdraw })
      await userEvent.click(screen.getByRole('button', { name: /Confirmed manually/ }))

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(onWithdraw).not.toHaveBeenCalled()
      expect(screen.queryByText('Delete this confirmation and its note?')).not.toBeInTheDocument()
    })

    it('tells a read-only reader why, rather than telling them to try again', async () => {
      const onConfirm = vi.fn().mockRejectedValue(new Error('403'))
      panel({ rules: [rule({ ruleId: 'oib2-fire-resistance-load-bearing', undecidable: 34 })], onConfirm })

      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      await userEvent.type(screen.getByLabelText('Why this is settled (optional)'), 'Geprüft')
      await userEvent.click(screen.getByRole('button', { name: 'Save confirmation' }))

      expect(await screen.findByText(/cannot be added or withdrawn/)).toBeInTheDocument()
      expect(screen.queryByTestId('bim-confirmation-failed')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Why this is settled (optional)')).toHaveValue('Geprüft')
    })

    it('says a brief it could not READ was not read, rather than naming gaps in it', () => {
      panel({
        rules: [rule({ ruleId: 'oib3-room-height', passed: 9 })],
        factsFailed: true,
        missingFacts: [],
      })
      expect(screen.getByText(/project brief could not be read/)).toBeInTheDocument()
      expect(screen.queryByText(/is missing from the project data/)).not.toBeInTheDocument()
    })

    it('offers nothing to confirm on a rule the model settled cleanly', () => {
      panel({ rules: [rule({ ruleId: 'oib3-room-height', passed: 9 })], onConfirm: vi.fn() })
      expect(screen.queryByRole('button', { name: 'Confirm manually' })).not.toBeInTheDocument()
    })

    it('shows a confirmation to a viewer who cannot add one', async () => {
      panel({ rules: [CONFIRMED] })
      await userEvent.click(screen.getByRole('button', { name: /Confirmed manually/ }))
      expect(screen.getByText(/Confirmed by Anna Muster on/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Confirm (manually|again)/ })).not.toBeInTheDocument()
    })

    it('gives the date alone when the person who confirmed has no name any more, never their id', async () => {
      panel({ rules: [{ ...CONFIRMED, confirmation: { ...CONFIRMED.confirmation!, confirmedByName: null } }] })
      await userEvent.click(screen.getByRole('button', { name: /Confirmed manually/ }))
      expect(screen.getByText(/^Confirmed on/)).toBeInTheDocument()
      expect(screen.queryByText(/user_01HZ/)).not.toBeInTheDocument()
    })
  })
})

describe('a confirmation that could not be saved', () => {
  const unsettled = rule({
    ruleId: 'oib2-fire-resistance-load-bearing',
    undecidable: 34,
    unknowns: [
      {
        status: 'undecidable',
        globalId: '0Fixture000000Wall0001',
        name: 'AW 38 Nord',
        storeyName: 'Erdgeschoss',
        reading: 'Kein Feuerwiderstand am Bauteil hinterlegt',
      },
    ],
  })

  const panel = (onConfirm: (ruleId: string, note: string) => Promise<void>) =>
    render(
      <IfcCompliancePanel
        rules={[unsettled]}
        isLoading={false}
        error={null}
        confirmationsFailed={false}
        onRetryConfirmations={vi.fn()}
        missingFacts={[]}
        askHref="/app/projects/p1/chat?ask=x"
        bcfHref={null}
        onConfirm={onConfirm}
      />
    )

  it('says so, instead of leaving the form open with no explanation', async () => {
    const user = userEvent.setup()
    panel(() => Promise.reject(new Error('offline')))

    await user.click(screen.getByTestId('bim-confirm-open'))
    await user.click(screen.getByTestId('bim-confirm-save'))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/NOT recorded/i)
    expect(screen.getByTestId('bim-confirm-save')).toBeInTheDocument()
  })
})
