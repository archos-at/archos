import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IfcCompliancePanel } from './ifc-compliance-panel'
import { NO_STAGE } from '../hooks/use-model-check'
import type { BimViewerElement } from '../lib/model-index'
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
    { reading: 'Lichte Durchgangsbreite 0,70 m', value: '0,70 m', total: 1, elements: [{ globalId: 'g-door-1', name: 'T-14', storeyName: 'Erdgeschoss' }] },
    {
      reading: 'Lichte Durchgangsbreite 0,90 m', value: '0,90 m',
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

const compliance = (overrides: Partial<React.ComponentProps<typeof IfcCompliancePanel>> = {}) => (
    <IfcCompliancePanel
      rules={[DOORS, UNRATED, EMPTY]}
      isLoading={false}
      error={null}
      confirmationsFailed={false}
      onRetryConfirmations={vi.fn()}
      askHref="/app/projects/p1/chat?ask=x"
      bcfHref="/api/projects/p1/bim/checks/export?modelId=m1"
      {...overrides}
    />
)

const panel = (overrides?: Parameters<typeof compliance>[0]) => render(compliance(overrides))

describe('IfcCompliancePanel', () => {
  const JUDGED = [
    { id: 'judged-0', label: 'Türen unter 0,80 m', status: 'fail' as const, globalIds: ['g-door-1'], total: 1, ruleId: DOORS.ruleId, value: null },
    { id: 'judged-1', label: 'Feuerwiderstand fehlt', status: 'warning' as const, globalIds: ['g-wall-1'], total: 1, ruleId: UNRATED.ruleId, value: null },
    { id: 'judged-2', label: 'Türen ab 0,80 m', status: 'pass' as const, globalIds: ['g-door-2', 'g-door-3'], total: 2, ruleId: DOORS.ruleId, value: null },
  ]
  const ELEMENTS = [
    ...DOORS.readings.flatMap(({ elements }) => elements),
    ...UNRATED.unknowns,
  ].map((element, expressId) => ({ ...element, expressId, ifcType: 'IfcDoor' }) as unknown as BimViewerElement)

  it('opens at the first subject with its values, leaves the judging to the agent and names what the model does not hold', () => {
    panel()
    expect(screen.getByRole('button', { name: /T-14/ })).toHaveTextContent('0,70 m')
    expect(screen.getByRole('button', { name: /2 elements/ })).toHaveTextContent('Erdgeschoss, Obergeschoss0,90 m')
    expect(screen.getByRole('button', { name: /34 without a value/ })).toBeInTheDocument()
    expect(screen.getByText('Not in the model: Fenster.')).toBeInTheDocument()
    expect(screen.queryByText(/not met/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Let .* judge it$/ })).toHaveAttribute('href', '/app/projects/p1/chat?ask=x')
  })

  it('leads with what was judged, and walks through every place that is not met or open', async () => {
    const check = { ...NO_STAGE, show: vi.fn() }
    const at = () => check.show.mock.lastCall?.map((told) => (Array.isArray(told) ? told.map(({ globalId }) => globalId) : told))
    const { rerender } = panel({ judged: JUDGED, elements: ELEMENTS, check })
    expect(at()).toEqual([['g-door-1'], null])
    expect(screen.getByText('Not met · 1 element')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /T-14/ })).toHaveTextContent('0,70 m')
    expect(screen.getByTestId('model-check-walk')).toHaveTextContent('2 places')

    await userEvent.click(screen.getByRole('button', { name: /T-14/ }))
    expect(at()).toEqual([['g-door-1'], 'g-door-1'])
    rerender(compliance({ judged: JUDGED, elements: ELEMENTS, check: { ...check, active: check.show.mock.lastCall?.[0][0] } }))
    expect(screen.getByTestId('model-check-walk')).toHaveTextContent('1 of 2')
    await userEvent.click(screen.getByRole('button', { name: 'Next place' }))
    expect(at()).toEqual([['g-wall-1'], 'g-wall-1'])
    expect(screen.queryByText('T-14')).not.toBeInTheDocument()
  })

  it('turns to a judgement that arrives while it is open', () => {
    const check = { ...NO_STAGE, show: vi.fn() }
    const { rerender } = panel({ elements: ELEMENTS, check })
    rerender(compliance({ judged: JUDGED, elements: ELEMENTS, check }))
    expect(check.show.mock.lastCall?.[0][0]).toMatchObject({ topic: 'judged-0', globalId: 'g-door-1' })
    expect(screen.getByText('Not met · 1 element').closest('button')).toHaveAttribute('aria-expanded', 'true')
  })

  it('hands the element in view on as an annotation, judged or not', async () => {
    const check = { ...NO_STAGE, show: vi.fn(), annotate: vi.fn() }
    const { rerender } = panel({ check })
    await userEvent.click(screen.getByRole('button', { name: /T-14/ }))
    rerender(compliance({ check: { ...check, active: check.show.mock.lastCall?.[0][0] } }))
    await userEvent.click(screen.getByRole('button', { name: 'Annotation' }))
    expect(check.annotate.mock.lastCall?.[0].note).toBe('T-14, Erdgeschoss: Lichte Durchgangsbreite 0,70 m.')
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
    const check = { ...NO_STAGE, show: vi.fn() }
    panel({ check })
    await userEvent.click(screen.getByRole('button', { name: /2 elements/ }))
    expect(check.show.mock.lastCall?.[0].map(({ globalId }: { globalId: string }) => globalId)).toEqual(['g-door-2', 'g-door-3'])
    expect(screen.getByRole('button', { name: /T-16/ })).toBeInTheDocument()
  })

  it('reports a failed run instead of an empty check', () => {
    panel({ rules: null, error: 'load-failed' })
    expect(screen.getByText('The values could not be read.')).toBeInTheDocument()
    expect(screen.queryByText(/No proof of compliance/)).not.toBeInTheDocument()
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
      await userEvent.click(screen.getByRole('button', { name: 'Confirm as met yourself' }))
      expect(document.activeElement).toBe(screen.getByLabelText('Why this is settled (optional)'))
    })

    it('gives focus back to the button that opened the form when it is cancelled', async () => {
      panel({ rules: [subject({ ruleId: 'oib2-fire-resistance-load-bearing', unread: 34 })], onConfirm: vi.fn() })
      await userEvent.click(screen.getByRole('button', { name: 'Confirm as met yourself' }))
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm as met yourself' }))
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

      await userEvent.click(screen.getByRole('button', { name: 'Confirm as met yourself' }))
      await userEvent.type(screen.getByLabelText('Why this is settled (optional)'), 'Geprüft')
      await userEvent.click(screen.getByRole('button', { name: 'Save confirmation' }))

      expect(await screen.findByText(/cannot be added or withdrawn/)).toBeInTheDocument()
      expect(screen.queryByTestId('bim-confirmation-failed')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Why this is settled (optional)')).toHaveValue('Geprüft')
    })

    it('offers nothing to confirm where the model holds no such element', () => {
      panel({ rules: [EMPTY], onConfirm: vi.fn() })
      expect(screen.queryByRole('button', { name: 'Confirm as met yourself' })).not.toBeInTheDocument()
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
        isLoading={false}
        error={null}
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
