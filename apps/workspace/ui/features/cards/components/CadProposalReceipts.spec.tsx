import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { change, drawn, fakeCadClient, PROJECT_ID, SCENES } from '@/app/dev/_fixtures/cad'
import { WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { CadClientProvider, type ChangeOnCard } from '@/features/cad'
import { useTakenOutStore } from '@/features/cad/hooks/use-change-selection'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import type { ProposedChangeStatus, ProposedChangeView } from '@/lib/proposals/types'
import { ProposalTransportProvider, type ProposalTransport } from '../hooks/proposal-transport'
import { OperationProposalReceipt } from './operation-receipts'

const proposal = (status: ProposedChangeStatus, changeId: string): ProposedChangeView =>
  ({
    id: `proposal-${changeId}`,
    kind: 'operation',
    projectId: PROJECT_ID,
    status,
    canDecide: status === 'proposed',
    payload: {
      operation: 'cad-change-apply',
      input: { params: { id: PROJECT_ID, changeId } },
      summary: '',
    },
    results: null,
    decidedAt: null,
    decidedByName: null,
  }) as unknown as ProposedChangeView

function draw(held: ChangeOnCard, decided: ProposedChangeStatus) {
  const apply = vi.fn<ProposalTransport['apply']>(() =>
    Promise.resolve({ proposal: proposal('applied', held.id) })
  )
  const transport: ProposalTransport = {
    live: false,
    get: () => Promise.resolve({ proposal: proposal(decided, held.id) }),
    apply,
    dismiss: () => Promise.resolve({ proposal: proposal('dismissed', held.id) }),
  }
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de" fixedLocale>
        <CadClientProvider value={fakeCadClient(SCENES.linked, [held])}>
          <ProposalTransportProvider value={transport}>
            <OperationProposalReceipt
              proposalId={`proposal-${held.id}`}
              title={held.title}
              operation="cad-change-apply"
              input={{ params: { id: PROJECT_ID, changeId: held.id } }}
            />
          </ProposalTransportProvider>
        </CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
  return apply
}

const acceptButton = () => screen.queryByRole('button', { name: /ändern$/ })

afterEach(() => {
  cleanup()
  useTakenOutStore.setState({ byChange: {} })
})

describe('a proposed change to the open model', () => {
  it('shows before and after, and applies only when the person accepts', async () => {
    const apply = draw(change('previewed'), 'proposed')
    expect(await screen.findByTestId('cad-change')).toBeTruthy()
    expect(apply).not.toHaveBeenCalled()
    await waitFor(() => expect(acceptButton()).toBeTruthy())
    fireEvent.click(acceptButton() as HTMLElement)
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
  })

  it('leaves the odd elements out at first and applies exactly the rest, with one press', async () => {
    const apply = draw(drawn(WALL_SCENE, 'previewed'), 'proposed')
    fireEvent.click(await screen.findByRole('checkbox', { name: /^AW-01\b/ }))
    fireEvent.click(await screen.findByRole('button', { name: '9 Wände ändern' }))
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    const stays = WALL_SCENE.changes.filter(
      ({ elementId }) => elementId === 'AW-01' || /Stiege|Lift/.test(elementId ?? '')
    )
    expect(new Set(apply.mock.calls[0][1]?.without)).toEqual(new Set(stays.map(({ guid }) => guid)))
  })

  it('takes the odd elements in with one press', async () => {
    draw(drawn(WALL_SCENE, 'previewed', { id: 'all-in' }), 'proposed')
    expect(await screen.findByRole('button', { name: '10 Wände ändern' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dazunehmen' }))
    expect(await screen.findByRole('button', { name: '15 Wände ändern' })).toBeTruthy()
  })

  it('has nothing to apply once every element is taken out', async () => {
    const apply = draw(drawn(WALL_SCENE, 'previewed', { id: 'none-left' }), 'proposed')
    await screen.findByRole('button', { name: '10 Wände ändern' })
    for (const tick of screen.getAllByRole('checkbox', { checked: true })) fireEvent.click(tick)
    expect(await screen.findByText('Kein Element ausgewählt.')).toBeTruthy()
    fireEvent.click(acceptButton() as HTMLElement)
    expect(apply).not.toHaveBeenCalled()
  })

  it('shrinks to one line without a button once a newer proposal has replaced it', async () => {
    draw(drawn(WALL_SCENE, 'previewed', { id: 'old', supersededBy: 'newer' }), 'proposed')
    expect((await screen.findByTestId('cad-change-closed')).textContent).toBe(
      'Ein neuerer Vorschlag hat diesen ersetzt.'
    )
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('shrinks the same way for every state in which the server closed it', async () => {
    const closed = { ...drawn(WALL_SCENE, 'previewed', { id: 'gone' }), status: 'withdrawn' }
    draw(closed as unknown as ChangeOnCard, 'proposed')
    expect((await screen.findByTestId('cad-change-closed')).textContent).toMatch(/^Zurückgezogen/)
    expect(acceptButton()).toBeNull()
  })

  it('ticks only the elements that were read back', async () => {
    const [missing] = WALL_SCENE.changes
    const outcome = { verified: 9, unverified: 1, unconfirmed: [missing.guid ?? ''] }
    draw(drawn(WALL_SCENE, 'applied', { id: 'one-missing', outcome }), 'applied')
    expect(await screen.findByText('Fertig, 9 von 10 Wände')).toBeTruthy()
    expect(screen.getAllByTestId('cad-plan-tick')).toHaveLength(9)
    expect(screen.getAllByTestId('cad-plan-unconfirmed')).toHaveLength(1)
  })

  it('names the undo step once the model confirmed the change', async () => {
    draw(change('applied'), 'applied')
    expect(await screen.findByText(/Rückgängig in Archicad mit/)).toBeTruthy()
    expect(acceptButton()).toBeNull()
  })

  it('claims neither success nor failure, and offers no retry, when the outcome is unknown', async () => {
    draw(change('unknown'), 'applied')
    expect(await screen.findByText('Unklar, ob die Änderung übernommen wurde')).toBeTruthy()
    expect(screen.queryByText('In Archicad übernommen')).toBeNull()
    expect(acceptButton()).toBeNull()
  })

  it('says nothing was changed when the change never reached the model', async () => {
    draw(change('previewed'), 'failed')
    expect(await screen.findByText('Am Modell wurde nichts geändert.')).toBeTruthy()
    expect(acceptButton()).toBeNull()
  })
})
