import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IfcCompliancePanel } from './ifc-compliance-panel'
import type { BimConfirmedReadings } from '@/lib/bim/rule-confirmations'

function subject(overrides: Partial<BimConfirmedReadings> & Pick<BimConfirmedReadings, 'ruleId'>): BimConfirmedReadings {
  return {
    confirmation: null,
    confirmationStale: false,
    titleDe: 'Tragende Bauteile: Feuerwiderstand',
    read: 0,
    unread: 0,
    readings: [],
    unknowns: [],
    truncated: false,
    missing: [],
    ...overrides,
  }
}

const DOORS = subject({
  ruleId: 'oib4-door-clear-width',
  titleDe: 'Türen: lichte Durchgangsbreite',
  read: 3,
  readings: [
    { reading: 'Lichte Durchgangsbreite 0,70 m', total: 1, elements: [{ globalId: 'g-door-1', name: 'T-14', storeyName: 'Erdgeschoss' }] },
    {
      reading: 'Lichte Durchgangsbreite 0,90 m',
      total: 2,
      elements: [
        { globalId: 'g-door-2', name: 'T-15', storeyName: 'Erdgeschoss' },
        { globalId: 'g-door-3', name: 'T-16', storeyName: 'Obergeschoss' },
      ],
    },
  ],
})

const UNRATED = subject({
  ruleId: 'oib2-fire-resistance-load-bearing',
  unread: 34,
  unknowns: [{ globalId: 'g-wall-1', name: 'AW 38', storeyName: 'Erdgeschoss', reading: 'Kein Feuerwiderstand am Bauteil hinterlegt' }],
  missing: [{ path: 'Pset_WallCommon.FireRating', elements: 34 }],
})

const EMPTY = subject({ ruleId: 'oib6-u-value-window', titleDe: 'Fenster: Wärmedurchgangskoeffizient' })

function panel(overrides: Partial<React.ComponentProps<typeof IfcCompliancePanel>> = {}) {
  return render(
    <IfcCompliancePanel
      rules={[DOORS, UNRATED, EMPTY]}
      shoppingList={[
        { path: 'Pset_WallCommon.FireRating', elements: 34, rules: ['oib2-fire-resistance-load-bearing'] },
      ]}
      isLoading={false}
      error={null}
      onShowElements={vi.fn()}
      confirmationsFailed={false}
      onRetryConfirmations={vi.fn()}
      askHref="/app/projects/p1/chat?ask=x"
      bcfHref="/api/projects/p1/bim/checks/export?modelId=m1"
      {...overrides}
    />
  )
}

describe('IfcCompliancePanel', () => {
  it('lists the values with their elements, and leaves the judging to the agent', () => {
    panel()
    expect(screen.getByText('Lichte Durchgangsbreite 0,70 m').closest('li')).toHaveTextContent('T-14 · Erdgeschoss')
    expect(screen.getByText('Lichte Durchgangsbreite 0,90 m').closest('li')).toHaveTextContent('2 elements · Erdgeschoss, Obergeschoss')
    expect(screen.getByText(/missing on 34 elements/)).toBeInTheDocument()
    expect(screen.queryByText(/not met/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Let .* judge it$/ })).toHaveAttribute('href', '/app/projects/p1/chat?ask=x')
  })

  it('offers the missing values as a BCF download, counting only the subjects with gaps', () => {
    panel()

    const link = screen.getByRole('link', { name: 'Missing value as BCF' })
    expect(link).toHaveAttribute('href', '/api/projects/p1/bim/checks/export?modelId=m1')
    expect(link).toHaveAttribute('download')
  })

  it('hides the download when nothing is missing', () => {
    panel({ rules: [DOORS, EMPTY] })

    expect(screen.queryByRole('link', { name: /as BCF/ })).not.toBeInTheDocument()
  })

  it('shows every element of a value in the model', async () => {
    const onShowElements = vi.fn()
    panel({ onShowElements })
    const line = screen.getByText('Lichte Durchgangsbreite 0,90 m').closest('li')
    await userEvent.click(within(line!).getByRole('button', { name: 'show in model' }))
    expect(onShowElements).toHaveBeenLastCalledWith(['g-door-2', 'g-door-3'])
  })

  it('reports a failed run instead of an empty check', () => {
    panel({ rules: null, shoppingList: null, error: 'load-failed' })
    expect(screen.getByText('The values could not be read.')).toBeInTheDocument()
    expect(screen.queryByText(/neither a verdict/)).not.toBeInTheDocument()
  })

  describe('human confirmations', () => {
    const CONFIRMED = subject({
      ruleId: 'oib2-fire-resistance-load-bearing',
      unread: 34,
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
      panel({ rules: [subject({ ruleId: 'oib2-fire-resistance-load-bearing', unread: 34 })], onConfirm: vi.fn() })
      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      expect(document.activeElement).toBe(screen.getByLabelText('Why this is settled'))
    })

    it('gives focus back to the button that opened the form when it is cancelled', async () => {
      panel({ rules: [subject({ ruleId: 'oib2-fire-resistance-load-bearing', unread: 34 })], onConfirm: vi.fn() })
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
      panel({ rules: [subject({ ruleId: 'oib2-fire-resistance-load-bearing', unread: 34 })], onConfirm })

      await userEvent.click(screen.getByRole('button', { name: 'Confirm manually' }))
      await userEvent.type(screen.getByLabelText('Why this is settled'), 'Geprüft')
      await userEvent.click(screen.getByRole('button', { name: 'Save confirmation' }))

      expect(await screen.findByText(/cannot be added or withdrawn/)).toBeInTheDocument()
      expect(screen.queryByTestId('bim-confirmation-failed')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Why this is settled')).toHaveValue('Geprüft')
    })

    it('offers nothing to confirm where the model holds no such element', () => {
      panel({ rules: [EMPTY], onConfirm: vi.fn() })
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
  const unsettled = subject({
    ruleId: 'oib2-fire-resistance-load-bearing',
    unread: 34,
    unknowns: [
      {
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
