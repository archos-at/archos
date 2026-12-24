import type { JSX, ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { change, drawn, fakeCadClient, PROJECT_ID, SCENES } from '@/app/dev/_fixtures/cad'
import { DOOR_SCENE, WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { FILINGS, filingProposal, refusedAs } from '@/app/dev/_fixtures/cad-proposals'
import { CadClientProvider, type ChangeOnCard } from '@/features/cad'
import { useTakenOutStore } from '@/features/cad/hooks/use-change-selection'
import { useChatStore } from '@/features/chat/store'
import { HtmlViewAskProvider, type HtmlViewAsk } from '@/features/html-views/view-host'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { UNLICENSED_MESSAGE } from '@/lib/cad/wire'
import { ProposalRequestError } from '@/lib/proposals/client'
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
    <I18nProvider initialLocale="de" fixedLocale>
      <CadClientProvider value={fakeCadClient(SCENES.linked, changes)}>
        <ProposalTransportProvider value={transport}>{children}</ProposalTransportProvider>
      </CadClientProvider>
    </I18nProvider>
  </AppConfigProvider>
)

const notThere = () => Promise.reject(new ProposalRequestError(404, 'NOT_FOUND', 'gone'))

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

  it('shows a change still being applied without a button when the window is opened again', async () => {
    draw(change('applying'), 'applied')
    expect(await screen.findByTestId('cad-change')).toBeTruthy()
    expect(acceptButton()).toBeNull()
  })

  it.each([
    ['create', '3 Bemaßungen anlegen'],
    ['modify', '3 Bemaßungen ändern'],
    ['delete', '3 Bemaßungen löschen'],
  ] as const)('says on the button what happens to the elements: %s', async (action, label) => {
    const row = { ...WALL_SCENE.changes[0], type: 'Dimension', field: null, action }
    const changes = ['A', 'B', 'C'].map((guid) => ({ ...row, guid, elementId: guid }))
    draw({ ...change('previewed', { id: `button-${action}` }), changes }, 'proposed')
    expect(await screen.findByRole('button', { name: label })).toBeTruthy()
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

  it('points out the elements unlike the others, and leaves them out with one press and back', async () => {
    draw(drawn(WALL_SCENE, 'previewed', { id: 'unlike' }), 'proposed')
    expect(await screen.findByText(/^5 haben bisher einen anderen Wert für .* als die übrigen 10: .*Stahlbeton/)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Diese auslassen' }))
    expect(await screen.findByRole('button', { name: '10 Wände ändern' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dazunehmen' }))
    expect(await screen.findByRole('button', { name: '15 Wände ändern' })).toBeTruthy()
  })

  it('names what the elements apart had so far and which they are, also where they had several values', async () => {
    const readOf = (testId: string) => screen.getByTestId(testId).textContent?.replaceAll('\u00A0', ' ')
    const [first, second, ...rest] = WALL_SCENE.changes.map((row) => ({ ...row, field: 'Höhe', before: 0.2, after: 0.9 }))
    const changes = [{ ...first, before: 2.46 }, { ...second, before: 0 }, ...rest]
    const unlike = [first, second].map(({ guid }) => guid ?? '')
    draw(drawn({ ...WALL_SCENE, changes, picture: { ...WALL_SCENE.picture, unlike } }, 'previewed', { id: 'several' }), 'proposed')
    const told = await screen.findByText(/^2 haben bisher einen anderen Wert für Höhe als die übrigen \d+: 2,46.* und 0/)
    expect(told.textContent).toContain(`2,46 (${first.elementId})`)
    expect(told.textContent).toMatch(new RegExp(`und 0[^(]*\\(${second.elementId}\\)$`))
    expect(readOf('cad-written-fields')).toBe('Ändert: Höhe (13 × 0,2 → 0,9; 1 × 2,46 → 0,9; 1 × 0 → 0,9)')
  })

  it('says on its face which library parts it changes, and of how many elements a value Archicad works out speaks', async () => {
    const readOf = (testId: string) => screen.getByTestId(testId).textContent?.replaceAll('\u00A0', ' ')
    const doors = DOOR_SCENE.changes.map((row, at) => ({ ...row, part: at < 8 ? 'Blockrahmentür 1-Fl' : 'Rechteckige Türöffnung DACH' }))
    const openings = doors.slice(8).map(({ guid }) => guid ?? '')
    const changes = [
      ...doors.map((row) => ({ ...row, field: 'height', before: 2, after: 2.1 })),
      ...doors.map((row) => ({ ...row, field: 'headHeight', before: 2.2, after: 2.3, follows: true as const })),
      ...doors.filter((_, at) => at % 2 === 0).map((row) => ({ ...row, field: 'RoughHeight', before: 2.04, after: 2.14, follows: true as const })),
    ]
    const fields = { RoughHeight: { name: 'Rohbauhöhe', measure: 'length' as const } }
    draw(drawn({ ...DOOR_SCENE, changes, picture: { ...DOOR_SCENE.picture, unlike: openings, fields } }, 'previewed', { id: 'kinds' }), 'proposed')
    expect(await screen.findByText('4 sind ein anderes Bibliothekselement: Rechteckige Türöffnung DACH')).toBeTruthy()
    expect(readOf('cad-kinds')).toBe('Davon: 8 × Blockrahmentür 1-Fl, 4 × Rechteckige Türöffnung DACH')
    expect(readOf('cad-written-fields')).toBe('Ändert: Höhe (2,00 m → 2,10 m)')
    expect(readOf('cad-computed')).toBe('Archicad rechnet dazu: Sturzhöhe (2,20 m → 2,30 m), Rohbauhöhe bei 6 der 12 (2,04 m → 2,14 m)')
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(readOf('cad-computed-along')).toContain('4 von 8 × Blockrahmentür 1-Fl')
    expect(readOf('cad-computed-along')).toContain('2 von 4 × Rechteckige Türöffnung DACH')
  })

  it('keeps its decision in sight while the reader scrolls through it', async () => {
    draw(drawn(DOOR_SCENE, 'previewed', { id: 'pinned' }), 'proposed')
    await waitFor(() => expect(acceptButton()).toBeTruthy())
    const pinned = acceptButton()?.closest('[data-pinned]')
    expect(pinned?.className).toMatch(/\bsticky\b/)
    expect(pinned?.className).toContain('var(--composer-h')
    expect(pinned?.compareDocumentPosition(screen.getByTestId('cad-change'))).toBe(Node.DOCUMENT_POSITION_PRECEDING)
  })

  it('brings the one line that remains back into view when a card in sight is turned down', async () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined)
    draw(drawn(WALL_SCENE, 'previewed', { id: 'turned-down' }), 'proposed')
    await screen.findByRole('button', { name: '15 Wände ändern' })
    fireEvent.click(await screen.findByRole('button', { name: 'Verwerfen' }))
    const line = await screen.findByTestId('cad-change-closed')
    await waitFor(() => expect(scrolled.mock.contexts.at(-1)).toBe(line))
    scrolled.mockRestore()
  })

  it('has nothing to apply once every element is taken out', async () => {
    const apply = draw(drawn(WALL_SCENE, 'previewed', { id: 'none-left' }), 'proposed')
    await screen.findByRole('button', { name: '15 Wände ändern' })
    for (const tick of screen.getAllByRole('checkbox', { checked: true })) fireEvent.click(tick)
    expect(await screen.findByText('Kein Element ausgewählt.')).toBeTruthy()
    fireEvent.click(acceptButton() as HTMLElement)
    expect(apply).not.toHaveBeenCalled()
  })

  it('shrinks to one line without a button once a newer proposal has replaced it', async () => {
    draw({ ...drawn(WALL_SCENE, 'previewed', { id: 'old' }), status: 'superseded' }, 'proposed', { get: notThere })
    expect((await screen.findByTestId('cad-change-closed')).textContent).toBe(
      'Ein neuerer Vorschlag hat diesen ersetzt.'
    )
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('shrinks the same way for every state in which the server closed it', async () => {
    draw({ ...drawn(WALL_SCENE, 'previewed', { id: 'gone' }), status: 'withdrawn' }, 'proposed')
    expect((await screen.findByTestId('cad-change-closed')).textContent).toMatch(/^Zurückgezogen/)
    expect(acceptButton()).toBeNull()
  })

  it('ticks only the elements that were read back', async () => {
    const [missing] = WALL_SCENE.changes
    const outcome = { verified: 14, unverified: 1, notConfirmed: [{ ...missing, found: null }] }
    draw(drawn(WALL_SCENE, 'applied', { id: 'one-missing', outcome }), 'applied')
    expect(await screen.findByText('Fertig, 14 von 15 Wänden')).toBeTruthy()
    expect(screen.getAllByTestId('cad-plan-tick')).toHaveLength(14)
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

  it('has the outcome looked up with one press, without a sentence to send first', async () => {
    const chatSendFn = vi.fn()
    useChatStore.setState({ chatSendFn })
    draw(change('unknown', { id: 'looked-up' }), 'applied', {}, () => true)
    fireEvent.click(await screen.findByRole('button', { name: 'Nachsehen lassen' }))
    expect(chatSendFn).toHaveBeenCalledWith(expect.stringMatching(/^Bitte sieh im Modell nach/))
  })

  it('says nothing was changed when the change never reached the model', async () => {
    draw(change('previewed'), 'failed')
    expect(await screen.findByText('Am Modell wurde nichts geändert.')).toBeTruthy()
    expect(acceptButton()).toBeNull()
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
      expect((await screen.findByTestId('proposal-refused')).textContent).toMatch(said)
      expect(screen.queryByText(/noch einmal|erneut/)).toBeNull()
      cleanup()
    }
  })

  it('stays calm when the proposal is gone and its change does not say why', async () => {
    draw(change('previewed'), 'proposed', { get: notThere })
    expect((await screen.findByTestId('cad-change-closed')).textContent).toMatch(/nicht mehr vorhanden/)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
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

  it('names how much of the model is in the file', async () => {
    file('filed-complete')
    expect(await screen.findByText('255 von 255 Wänden')).toBeTruthy()
    expect(ticked()).toBeTruthy()
  })

  it('has no tick when something is missing, and names only what is', async () => {
    file('filed-incomplete')
    expect(await screen.findByText('IFC abgelegt, aber nicht vollständig')).toBeTruthy()
    const lines = [...screen.getByTestId('cad-filed-coverage').children].map((line) => line.textContent)
    expect(lines).toEqual(['0 von 61 Räumen', '238 von 255 Wänden'])
    expect(ticked()).toBeNull()
  })

  it('says nothing about completeness when nobody counted', async () => {
    file('filed-uncounted')
    expect(await screen.findByText('IFC im Projekt abgelegt')).toBeTruthy()
    expect(screen.queryByTestId('cad-filed-coverage')).toBeNull()
    expect(ticked()).toBeTruthy()
  })

  it('says plainly that a demo version cannot hand out the whole model', async () => {
    const refusal = { label: 'IFC', ok: false, reason: UNLICENSED_MESSAGE }
    show({ ...filingProposal('filing', FILINGS['filed-running']), status: 'failed', results: [refusal] })
    expect(await screen.findByText(/Demo/)).toBeTruthy()
    cleanup()
    show(filingProposal('filing', { status: 'failed', reason: 'unlicensed', message: 'x' }))
    expect(await screen.findByText(/Demo/)).toBeTruthy()
    expect(ticked()).toBeNull()
    expect(screen.getByTestId('proposal-decided-by').textContent).toMatch(/^Versucht von/)
  })

  it('claims no file while it is still being written', async () => {
    file('filed-running')
    expect(await screen.findByText('Archicad schreibt die IFC noch')).toBeTruthy()
    expect(ticked()).toBeNull()
  })
})
