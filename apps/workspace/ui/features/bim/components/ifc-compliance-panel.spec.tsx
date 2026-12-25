import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IfcCompliancePanel } from './ifc-compliance-panel'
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

const SUMMARY = {
  rulesApplicable: 2,
  rulesNotApplicable: 1,
  rulesFailing: 1,
  rulesUndecidable: 1,
  rulesPassing: 0,
  rulesEmpty: 0,
  elementsFailed: 2,
  elementsUndecidable: 34,
}

function panel(overrides: Partial<React.ComponentProps<typeof IfcCompliancePanel>> = {}) {
  return render(
    <IfcCompliancePanel
      rules={[FAILING, UNDECIDABLE, STOOD_DOWN]}
      summary={SUMMARY}
      shoppingList={[
        { path: 'Pset_WallCommon.FireRating', elements: 34, rules: ['oib2-fire-resistance-load-bearing'] },
      ]}
      isLoading={false}
      error={null}
      projectId="p1"
      modelFilename="haus-a.ifc"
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
  it('offers the open items as a BCF download, counting only the rules with work left', () => {
    panel()

    const link = screen.getByRole('link', { name: /2 open items as BCF/ })
    expect(link).toHaveAttribute('href', '/api/projects/p1/bim/checks/export?modelId=m1')
    expect(link).toHaveAttribute('download')
  })

  it('hides the download when the ledger has nothing to export', () => {
    panel({ rules: [STOOD_DOWN] })

    expect(screen.queryByRole('link', { name: /as BCF/ })).not.toBeInTheDocument()
  })

  it('links a failing element into the model, highlighted and ghosted', () => {
    panel()
    const link = screen.getByRole('link', { name: 'T-14' })
    const href = link.getAttribute('href') ?? ''
    expect(href).toContain('element=g-door-1')
    expect(href).toContain('hl=fail%3Ag-door-1')
    expect(href).toContain('xray=1')
  })

  it('offers one link that highlights every element a rule failed on', () => {
    panel()
    const group = screen.getByText('Not met:').closest('p')
    const href = within(group!).getByRole('link').getAttribute('href') ?? ''
    expect(href).toContain('hl=fail%3Ag-door-1%2Cg-door-2')
  })

  it('says a hint as the records word it, offers no signature and keeps it out of the export count', () => {
    const hint = 'Hinweis: Schwellwerte aus Ausgabe Mai 2023; am Standort gilt Ausgabe April 2019 über StBTV'
    panel({ rules: [FAILING, { ...UNDECIDABLE, hint }], onConfirm: vi.fn() })
    expect(screen.getByText(hint)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Confirm manually' })).toHaveLength(1)
    expect(screen.getByRole('link', { name: /One open item as BCF/ })).toBeInTheDocument()
  })

  it('reports a failed run instead of an empty check', () => {
    panel({ rules: null, summary: null, shoppingList: null, error: 'load-failed' })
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

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      expect(onWithdraw).not.toHaveBeenCalled()
      expect(screen.getByText('Delete this confirmation and its note?')).toBeInTheDocument()

      await userEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
      expect(onWithdraw).toHaveBeenCalledWith('oib2-fire-resistance-load-bearing')
    })

    it('lets the reader back out of the withdrawal', async () => {
      const onWithdraw = vi.fn().mockResolvedValue(undefined)
      panel({ rules: [CONFIRMED], onConfirm: vi.fn(), onWithdraw })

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

    it('shows a confirmation to a viewer who cannot add one', () => {
      panel({ rules: [CONFIRMED] })
      expect(screen.getByText(/Confirmed by Anna Muster on/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Confirm/ })).not.toBeInTheDocument()
    })

    it('gives the date alone when the person who confirmed has no name any more, never their id', () => {
      panel({ rules: [{ ...CONFIRMED, confirmation: { ...CONFIRMED.confirmation!, confirmedByName: null } }] })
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
        summary={null}
        shoppingList={[]}
        isLoading={false}
        error={null}
        projectId="p1"
        modelFilename="haus.ifc"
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
