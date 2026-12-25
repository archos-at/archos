import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IfcCompliancePanel } from './ifc-compliance-panel'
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

function panel(overrides: Partial<React.ComponentProps<typeof IfcCompliancePanel>> = {}) {
  return render(
    <IfcCompliancePanel
      rules={[FAILING, UNDECIDABLE, STOOD_DOWN]}
      shoppingList={[
        { path: 'Pset_WallCommon.FireRating', elements: 34, rules: ['oib2-fire-resistance-load-bearing'] },
      ]}
      isLoading={false}
      error={null}
      onShowElements={vi.fn()}
      confirmationsFailed={false}
      onRetryConfirmations={vi.fn()}
      missingFacts={[]}
      askHref="/app/projects/p1/chat?ask=x"
      bcfHref="/api/projects/p1/bim/checks/export?modelId=m1"
      {...overrides}
    />
  )
}

describe('IfcCompliancePanel', () => {
  it('leads with what needs the architect, open, and folds what is settled to its count', async () => {
    const passing = rule({ ruleId: 'oib4-stair-rise-run-ratio', titleDe: 'Treppen', passed: 3 })
    const empty = rule({ ruleId: 'oib5-sound-insulation-declared', titleDe: 'Trennbauteile' })
    panel({ rules: [passing, empty, STOOD_DOWN, UNDECIDABLE, FAILING] })
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Not met1',
      'Not decidable1',
      'Met1',
      'Not applied1',
      'No elements in the model1',
    ])
    expect(screen.getByText('T-14')).toBeVisible()
    expect(screen.queryByText('Treppen')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Met/ }))
    expect(screen.getByText('Treppen')).toBeInTheDocument()
    expect(screen.getByText('3 met')).toBeInTheDocument()
  })

  it('keeps the undecidable elements of a rule that also fails', () => {
    panel({ rules: [{ ...FAILING, undecidable: 1, unknowns: UNDECIDABLE.unknowns }] })
    expect(screen.getByText(/^2 not met/)).toBeInTheDocument()
    expect(screen.getByText(/^1 not decidable/)).toBeInTheDocument()
    expect(screen.getByText('12 met')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AW 38' })).toBeInTheDocument()
  })

  it('names what the model lacks only for a rule that still waits on it', () => {
    const { unmount } = panel()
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

  it('shows a failing element in the model, or every element the rule failed on', async () => {
    const onShowElements = vi.fn()
    panel({ onShowElements })
    await userEvent.click(screen.getByRole('button', { name: 'T-14' }))
    expect(onShowElements).toHaveBeenLastCalledWith(['g-door-1'], 'fail')

    const group = screen.getByText(/^2 not met/).closest('p')
    await userEvent.click(within(group!).getByRole('button'))
    expect(onShowElements).toHaveBeenLastCalledWith(['g-door-1', 'g-door-2'], 'fail')
  })

  it('says a hint as the records word it, offers no signature and keeps it out of the export', () => {
    const hint = 'Hinweis: Schwellwerte aus Ausgabe Mai 2023; am Standort gilt Ausgabe April 2019 über StBTV'
    panel({ rules: [{ ...UNDECIDABLE, hint }], onConfirm: vi.fn() })
    expect(screen.getByText(hint)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm manually' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /BCF/ })).not.toBeInTheDocument()
  })

  it('reports a failed run instead of an empty check', () => {
    panel({ rules: null, shoppingList: null, error: 'load-failed' })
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

    it('takes the focus along when a signed rule moves to its new group', async () => {
      const open: BimRuleResultWithConfirmation = { ...CONFIRMED, confirmation: null }
      const props = { shoppingList: null, isLoading: false, error: null, onShowElements: vi.fn(), confirmationsFailed: false, onRetryConfirmations: vi.fn(), missingFacts: [], askHref: null, bcfHref: null }
      function Page() {
        const [rules, setRules] = useState([open])
        return <IfcCompliancePanel {...props} rules={rules} onConfirm={async () => setRules([CONFIRMED])} />
      }
      render(<Page />)
      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      await userEvent.click(screen.getByRole('button', { name: 'Save confirmation' }))
      await waitFor(() => expect(screen.getByRole('button', { name: /^Confirmed manually/ })).toHaveFocus())
    })

    it('lands the reader in the note field they just asked for', async () => {
      panel({ rules: [rule({ ruleId: 'oib2-fire-resistance-load-bearing', undecidable: 34 })], onConfirm: vi.fn() })
      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      expect(document.activeElement).toBe(screen.getByLabelText('Why this is settled'))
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
      await userEvent.click(screen.getByRole('button', { name: /^Confirmed manually/ }))

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      expect(onWithdraw).not.toHaveBeenCalled()
      expect(screen.getByText('Delete this confirmation and its note?')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      expect(onWithdraw).toHaveBeenCalledWith('oib2-fire-resistance-load-bearing')
    })

    it('lets the reader back out of the withdrawal', async () => {
      const onWithdraw = vi.fn().mockResolvedValue(undefined)
      panel({ rules: [CONFIRMED], onConfirm: vi.fn(), onWithdraw })
      await userEvent.click(screen.getByRole('button', { name: /^Confirmed manually/ }))

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(onWithdraw).not.toHaveBeenCalled()
      expect(screen.queryByText('Delete this confirmation and its note?')).not.toBeInTheDocument()
    })

    it('tells a read-only reader why, rather than telling them to try again', async () => {
      const onConfirm = vi.fn().mockRejectedValue(new Error('403'))
      panel({ rules: [rule({ ruleId: 'oib2-fire-resistance-load-bearing', undecidable: 34 })], onConfirm })

      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      await userEvent.type(screen.getByLabelText('Why this is settled'), 'Geprüft')
      await userEvent.click(screen.getByRole('button', { name: 'Save confirmation' }))

      expect(await screen.findByText(/cannot be added or withdrawn/)).toBeInTheDocument()
      expect(screen.queryByTestId('bim-confirmation-failed')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Why this is settled')).toHaveValue('Geprüft')
    })

    it('says a brief it could not READ was not read, rather than naming gaps in it', () => {
      panel({
        rules: [rule({ ruleId: 'oib3-room-height', passed: 9 })],
        factsFailed: true,
        missingFacts: [],
      })
      expect(screen.getByText(/project brief could not be read/)).toBeInTheDocument()
      expect(screen.queryByText(/Some rules depend on project data/)).not.toBeInTheDocument()
    })

    it('offers nothing to confirm on a rule the model settled cleanly', () => {
      panel({ rules: [rule({ ruleId: 'oib3-room-height', passed: 9 })], onConfirm: vi.fn() })
      expect(screen.queryByRole('button', { name: 'Confirm manually' })).not.toBeInTheDocument()
    })

    it('shows a confirmation to a viewer who cannot add one', async () => {
      panel({ rules: [CONFIRMED] })
      await userEvent.click(screen.getByRole('button', { name: /^Confirmed manually/ }))
      expect(screen.getByText(/Confirmed by Anna Muster on/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Confirm (manually|again)/ })).not.toBeInTheDocument()
    })

    it('gives the date alone when the person who confirmed has no name any more, never their id', async () => {
      panel({ rules: [{ ...CONFIRMED, confirmation: { ...CONFIRMED.confirmation!, confirmedByName: null } }] })
      await userEvent.click(screen.getByRole('button', { name: /^Confirmed manually/ }))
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
        shoppingList={[]}
        isLoading={false}
        error={null}
        onShowElements={vi.fn()}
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
