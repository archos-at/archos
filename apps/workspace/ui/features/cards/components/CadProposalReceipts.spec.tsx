import type { JSX, ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { change, drawn, fakeCadClient, PROJECT_ID, REACHING_ROWS, REACHING_STEPS, SCENES } from '@/app/dev/_fixtures/cad'
import { WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { FILINGS, filingProposal, refusedAs } from '@/app/dev/_fixtures/cad-proposals'
import { CadClientProvider, type ChangeOnCard } from '@/features/cad'
import { useTakenOutStore } from '@/features/cad/hooks/use-change-selection'
import { useChatStore } from '@/features/chat/store'
import { HtmlViewAskProvider, type HtmlViewAsk } from '@/features/html-views/view-host'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { RequestError } from '@/lib/api/json-client'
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

const Office = ({
  changes = [],
  transport,
  children,
}: {
  changes?: ChangeOnCard[]
  transport: ProposalTransport
  children: ReactNode
}): JSX.Element => (
  <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
    <I18nProvider initialLocale="de">
      <CadClientProvider value={fakeCadClient(SCENES.linked, changes)}>
        <ProposalTransportProvider value={transport}>{children}</ProposalTransportProvider>
      </CadClientProvider>
    </I18nProvider>
  </AppConfigProvider>
)

const notThere = () => Promise.reject(new RequestError(404, 'NOT_FOUND', 'gone'))

function draw(
  held: ChangeOnCard,
  decided: ProposedChangeStatus,
  over: Partial<ProposalTransport> = {},
  ask: HtmlViewAsk | null = null
) {
  const apply = vi.fn<ProposalTransport['apply']>(() =>
    Promise.resolve({ proposal: proposal('applied', held.id) })
  )
  const transport: ProposalTransport = {
    live: false,
    get: () => Promise.resolve({ proposal: proposal(decided, held.id) }),
    apply,
    dismiss: () => Promise.resolve({ proposal: proposal('dismissed', held.id) }),
    ...over,
  }
  render(
    <Office changes={[held]} transport={transport}>
      <HtmlViewAskProvider value={ask}>
        <OperationProposalReceipt
          proposalId={`proposal-${held.id}`}
          title={held.title}
          operation="cad-change-apply"
          input={{ params: { id: PROJECT_ID, changeId: held.id } }}
        />
      </HtmlViewAskProvider>
    </Office>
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

  it('lets the agent go on once the change is in the model, and not while it still answers', async () => {
    const chatSendFn = vi.fn()
    useChatStore.setState({ chatSendFn, isStreaming: true })
    const held = change('previewed', { id: 'goes-on' })
    draw(held, 'proposed', { apply: () => { held.status = 'applied'; return Promise.resolve({ proposal: proposal('applied', held.id) }) } }, vi.fn() as never)
    await waitFor(() => expect(acceptButton()).toBeTruthy())
    fireEvent.click(acceptButton() as HTMLElement)
    await waitFor(() => expect(acceptButton()).toBeNull())
    expect(chatSendFn).not.toHaveBeenCalled()
    act(() => useChatStore.setState({ isStreaming: false }))
    await waitFor(() => expect(chatSendFn).toHaveBeenCalledTimes(1))
    expect(chatSendFn).toHaveBeenCalledWith(`Übernommen: ${held.title}`, { appliedChange: 'goes-on' })
    act(() => useChatStore.setState({ chatSendFn: null }))
  })

  it('does not start a turn for a change that was applied before the chat was opened', async () => {
    const chatSendFn = vi.fn()
    useChatStore.setState({ chatSendFn })
    draw(change('applied', { id: 'old' }), 'applied', {}, vi.fn() as never)
    await screen.findByTestId('cad-change')
    expect(chatSendFn).not.toHaveBeenCalled()
    act(() => useChatStore.setState({ chatSendFn: null }))
  })

  it('sends one apply however often the button is pressed, and says it is under way', async () => {
    const pressed = vi.fn()
    draw(change('previewed', { id: 'pressed-twice' }), 'proposed', {
      apply: () => {
        pressed()
        return new Promise(() => undefined)
      },
    })
    await waitFor(() => expect(acceptButton()).toBeTruthy())
    const button = acceptButton() as HTMLElement
    fireEvent.click(button)
    fireEvent.click(button)
    fireEvent.click(button)
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('proposes every element it was asked for, and applies all but the one pressed away', async () => {
    const apply = draw(drawn(WALL_SCENE, 'previewed'), 'proposed')
    expect(await screen.findByRole('button', { name: '15 Wände ändern' })).toBeTruthy()
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(15)
    fireEvent.click(screen.getByRole('checkbox', { name: /^AW-01\b/ }))
    fireEvent.click(await screen.findByRole('button', { name: '14 Wände ändern' }))
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    const out = WALL_SCENE.changes.filter(({ elementId }) => elementId === 'AW-01')
    expect(apply.mock.calls[0][1]?.without).toEqual(out.map(({ guid }) => guid))
  })

  it('names its button after steps that only run, and after plans that are only published', async () => {
    const steps = { changes: REACHING_ROWS, rehearsed: false, takeBack: 'not' as const }
    draw(change('previewed', { id: 'runs', ...steps, unrehearsed: REACHING_STEPS }), 'proposed')
    expect(await screen.findByRole('button', { name: 'Ausführen' })).toBeTruthy()
    const published = REACHING_STEPS.filter(({ touches }) => touches?.some(({ does }) => does === 'publishes'))
    draw(change('previewed', { id: 'publishes', ...steps, unrehearsed: published }), 'proposed')
    expect(await screen.findByRole('button', { name: 'Ausgeben' })).toBeTruthy()
  })

  it('does not name the full number while Archicad carries out a change with one element pressed away', async () => {
    const scene = drawn(WALL_SCENE, 'previewed', { id: 'under-way' })
    const [out] = scene.changes.flatMap(({ guid }) => guid ?? [])
    useTakenOutStore.setState({ byChange: { 'under-way': [out] } })
    draw(scene, 'applied')
    await waitFor(() => expect(screen.getByTestId('cad-change').dataset.status).toBe('applying'))
    expect(screen.getByTestId('cad-change').textContent).not.toMatch(/15 Außenwände/)
    expect(screen.getByTestId('cad-change').textContent).toMatch(/Außenwände im 2. OG bekommen/)
  })

  it('has nothing to apply once every element is taken out', async () => {
    const apply = draw(drawn(WALL_SCENE, 'previewed', { id: 'none-left' }), 'proposed')
    await screen.findByRole('button', { name: '15 Wände ändern' })
    for (const tick of screen.getAllByRole('checkbox', { checked: true })) fireEvent.click(tick)
    expect(await screen.findByText('Kein Element ausgewählt.')).toBeTruthy()
    fireEvent.click(acceptButton() as HTMLElement)
    expect(apply).not.toHaveBeenCalled()
  })

  it('says what the change runs into above the part its button stays inside', async () => {
    draw(drawn(WALL_SCENE, 'previewed', { id: 'weighed', cautions: [{ text: 'Der Raum wird schmaler.', elements: [] }] }), 'proposed')
    const button = await screen.findByRole('button', { name: '15 Wände ändern' })
    const pinned = button.closest('[data-pinned]')
    expect(pinned).toBeTruthy()
    expect(pinned?.parentElement?.contains(screen.getByTestId('cad-story-picture'))).toBe(true)
    expect(pinned?.parentElement?.contains(screen.getByTestId('cad-cautions'))).toBe(false)
  })

  it('offers to work out anew what never reached the model', async () => {
    const ask = vi.spyOn(useChatStore.getState(), 'sendOrPrefill').mockImplementation(() => undefined)
    draw(change('previewed', { id: 'never-reached' }), 'failed', {}, () => true)
    const again = await screen.findByRole('button', { name: 'Neu ausrechnen' })
    const card = screen.getByTestId('cad-change').textContent
    expect(card).toContain('Am Modell wurde nichts geändert.')
    expect(card).not.toContain('Archicad hat die Änderung nicht angenommen')
    fireEvent.click(again)
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
  })

  it('shrinks to one line without a button once a newer proposal has replaced it', async () => {
    draw({ ...drawn(WALL_SCENE, 'previewed', { id: 'old' }), status: 'superseded' }, 'proposed', { get: notThere })
    expect((await screen.findByTestId('cad-change-closed')).textContent).toBe(
      'Ein neuerer Vorschlag hat diesen ersetzt.'
    )
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('says why a press was refused, and never to try again for a reason it does not know', async () => {
    const refusals = [
      [refusedAs(422, 'inseparable'), /nur gemeinsam ändern/],
      [refusedAs(503, 'already_applied'), /schon übernommen/],
      [refusedAs(422, 'something_new'), /Fragen Sie im Chat nach/],
    ] as const
    for (const [refusal, said] of refusals) {
      draw(change('previewed'), 'proposed', { apply: () => Promise.reject(refusal) })
      await waitFor(() => expect(acceptButton()).toBeTruthy())
      fireEvent.click(acceptButton() as HTMLElement)
      const told = await screen.findByTestId('proposal-refused')
      expect(told.textContent).toMatch(said)
      expect(told.closest('[data-pinned]')).not.toBeNull()
      expect(screen.queryByText(/noch einmal|erneut/)).toBeNull()
      cleanup()
    }
  })
})

describe('a model filed as IFC', () => {
  const file = (name: keyof typeof FILINGS) => show(filingProposal('filing', FILINGS[name]))
  const show = (proposal: ProposedChangeView) => {
    const answer = { proposal }
    const reply = () => Promise.resolve(answer)
    render(
      <Office transport={{ live: false, get: reply, apply: reply, dismiss: reply }}>
        <OperationProposalReceipt
          proposalId="filing"
          title="IFC"
          operation="cad-publish"
          input={{ params: { id: PROJECT_ID } }}
        />
      </Office>
    )
  }
  const ticked = () => document.querySelector('[data-outcome="accepted"]')

  it('has no tick when something is missing, and names only what is', async () => {
    file('filed-incomplete')
    expect(await screen.findByText('IFC abgelegt, aber nicht vollständig')).toBeTruthy()
    const lines = [...screen.getByTestId('cad-filed-coverage').children].map((line) => line.textContent)
    expect(lines).toEqual(['0 von 61 Räumen', '238 von 255 Wänden'])
    expect(ticked()).toBeNull()
  })

  it('claims no file while it is still being written', async () => {
    file('filed-running')
    expect(await screen.findByText('Archicad schreibt die IFC noch')).toBeTruthy()
    expect(ticked()).toBeNull()
  })
})
