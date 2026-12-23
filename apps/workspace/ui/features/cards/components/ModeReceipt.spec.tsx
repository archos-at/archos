import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, SCENES } from '@/app/dev/_fixtures/cad'
import { MODE_SCENES, modeProposalId, modeTransport } from '@/app/dev/_fixtures/work-mode'
import { CadClientProvider } from '@/features/cad'
import { useChatStore } from '@/features/chat/store'
import { HtmlViewAskProvider } from '@/features/html-views/view-host'
import { I18nProvider } from '@/i18n'
import { workModeCopy } from '@/i18n/namespaces/work-mode'
import { ASK_REASONS, DIFFERENCES } from '@/lib/autonomy/wire'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { ProposalTransportProvider, type ProposalTransport } from '../hooks/proposal-transport'
import { OperationProposalGroup } from './OperationProposalGroup'
import { OperationProposalReceipt } from './operation-receipts'

const asked = vi.fn()

function draw(names: readonly string[], over: Partial<ProposalTransport> = {}, grouped = false) {
  const scenes = MODE_SCENES.filter(({ name }) => names.includes(name))
  const receipts = scenes.map(({ name, title, operation, input }) => (
    <OperationProposalReceipt key={name} proposalId={modeProposalId(name)} title={title} operation={operation} input={input} />
  ))
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de" fixedLocale>
        <CadClientProvider value={fakeCadClient(SCENES.linked, scenes.flatMap(({ change }) => change ?? []))}>
          <HtmlViewAskProvider value={() => true}>
            <ProposalTransportProvider value={{ ...modeTransport(scenes), ...over }}>
              {grouped ? <OperationProposalGroup count={scenes.length}>{receipts}</OperationProposalGroup> : receipts}
            </ProposalTransportProvider>
          </HtmlViewAskProvider>
        </CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
}
const line = () => screen.findByTestId('mode-line')
const button = (name: string | RegExp) => screen.queryByRole('button', { name })

afterEach(() => {
  cleanup()
  asked.mockClear()
})

describe('what was done without asking', () => {
  it.each([
    ['model-running', 'running', /^Wird gemacht: 15 Außenwände/],
    ['model-rooms-follow', 'running', /^Wird gemacht: 15 Außenwände/],
    ['model-done', 'done', /^Erledigt: 15 Außenwände/],
    ['model-adjusted-along', 'done', /^Erledigt: 15 Außenwände/],
    ['model-rooms-old', 'done', /^Erledigt: 15 Außenwände/],
    ['model-taken-back-by-itself', 'takenBack', /^Zurückgenommen: 12 Türen/],
    ['model-taken-back-by-person', 'takenBack', /^Zurückgenommen: 15 Außenwände/],
    ['model-otherwise', 'otherwise', /^Anders herausgekommen: 12 Türen/],
    ['plain-running', 'running', 'Wird gemacht: Ordner anlegen · Behörde'],
    ['plain-done', 'done', 'Erledigt: Ordner anlegen · Behörde'],
    ['plain-moved', 'done', 'Erledigt: Dokument verschieben · Lageplan 1:500.pdf · Einreichung'],
    ['plain-taken-back', 'takenBack', 'Zurückgenommen: Ordner anlegen · Behörde'],
    ['plain-failed', 'failed', 'Nicht gemacht: Ordner anlegen · Behörde'],
  ])('%s is one line and asks nothing', async (name, outcome, said) => {
    draw([name])
    expect((await line()).dataset.outcome).toBe(outcome)
    expect(screen.getByText(said)).toBeTruthy()
    expect(button(/ändern$|^Übernehmen$|^Verwerfen$/)).toBeNull()
  })

  it('never offers a way back while it runs, and says what the program waits for', async () => {
    draw(['model-running-question'])
    await line()
    expect(button('Zurücknehmen')).toBeNull()
    expect(screen.getByText(/Archicad fragt vermutlich etwas/)).toBeTruthy()
  })

  it('takes a model change back with one press', async () => {
    draw(['model-done'])
    await line()
    fireEvent.click(button('Zurücknehmen') as HTMLElement)
    await waitFor(async () => expect((await line()).dataset.outcome).toBe('takenBack'), { timeout: 4_000 })
    expect(button('Zurücknehmen')).toBeNull()
  })

  it('takes anything else back with one press', async () => {
    draw(['plain-done'])
    await line()
    fireEvent.click(button('Zurücknehmen') as HTMLElement)
    await waitFor(async () => expect((await line()).dataset.outcome).toBe('takenBack'), { timeout: 4_000 })
  })

  it('leaves alone what somebody worked on since, and says so', async () => {
    draw(['plain-worked-on-since'])
    await line()
    fireEvent.click(button('Zurücknehmen') as HTMLElement)
    expect(await screen.findByText(/seither hat jemand daran gearbeitet/, {}, { timeout: 4_000 })).toBeTruthy()
    expect((await line()).dataset.outcome).toBe('done')
  })

  it('says what differed when it took something back by itself, and offers to work it out again', async () => {
    useChatStore.setState({ chatSendFn: asked })
    draw(['model-taken-back-by-itself'])
    expect((await line()).textContent).toContain('2 Werte ließen sich nicht bestätigen. Der Schalter wurde deshalb auf „Erst fragen“ zurückgestellt.')
    fireEvent.click(button('Neu ausrechnen') as HTMLElement)
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['model-adjusted-along', 'cad-own-changed', 'Archicad hat dabei an denselben Elementen angepasst: Referenzlinie, Lage'],
    ['model-rooms-old', 'cad-zones-left', '2.03 Wohnküche, 2.06 Wohnküche haben noch die alte Raumfläche.'],
  ])('%s confirms only what was asked for, names the rest beside it, and can be taken back', async (name, where, said) => {
    draw([name])
    const { textContent } = await line()
    expect(textContent).toContain('Was verlangt war, ist bestätigt.')
    expect(textContent).not.toMatch(/angekündigt|Erst fragen/)
    expect(screen.getByTestId(where).textContent).toContain(said)
    expect(button('Zurücknehmen')).toBeTruthy()
  })

  it('names what Archicad kept although it was taken back', async () => {
    draw(['model-taken-back-by-person'])
    await line()
    expect(within(screen.getByTestId('cad-stays')).getByText('Referenzlinie')).toBeTruthy()
  })

  it('says plainly when Archicad cannot give back all of it', async () => {
    draw(['model-not-whole'])
    const { textContent } = await line()
    expect(textContent).toContain('es lässt sich nicht ganz zurücknehmen. Der Schalter wurde deshalb auf „Erst fragen“ zurückgestellt.')
    expect(textContent).not.toContain('Von selbst')
  })

  it('says which rooms it still waits for before it calls anything done', async () => {
    draw(['model-rooms-follow'])
    await line()
    expect(screen.getByTestId('cad-zones-following')).toBeTruthy()
    expect(button('Zurücknehmen')).toBeNull()
  })

  it('keeps the full card where nobody knows how it ended, and says there that the switch was put back', async () => {
    draw(['model-unclear'])
    expect(await screen.findByText('Unklar, ob die Änderung übernommen wurde')).toBeTruthy()
    expect(screen.getByText('Der Schalter wurde deshalb auf „Erst fragen“ zurückgestellt.')).toBeTruthy()
    expect(screen.queryByTestId('mode-line')).toBeNull()
  })

  it('stands without a heading that would ask for a decision', async () => {
    draw(['plain-done', 'plain-moved'], {}, true)
    await waitFor(() => expect(screen.getAllByTestId('mode-line')).toHaveLength(2))
    expect(screen.queryByText(/Aktionen vorgeschlagen/)).toBeNull()
  })

  it('keeps the heading as soon as one of them waits', async () => {
    draw(['plain-done', 'plain-asked-always'], { applyMany: () => Promise.resolve({ results: [] }) }, true)
    expect(await screen.findByText('2 Aktionen vorgeschlagen')).toBeTruthy()
  })
})

describe('what still asks', () => {
  it.each([
    ['model-asked-deletes', 'Braucht Ihr Ja: löscht 3 Wände', '3 Wände löschen'],
    ['model-asked-twice', 'Braucht Ihr Ja: überschreibt 2 berechnete Werte · lässt sich nicht ganz zurücknehmen', '15 Wände ändern'],
    ['plain-asked-always', 'Braucht Ihr Ja: geschieht nie von selbst', 'Übernehmen'],
    ['plain-asked', 'Braucht Ihr Ja: ändert, wer es öffnen kann · der Name kann dort schon vergeben sein', 'Übernehmen'],
  ])('%s says in a few words why, beside its button', async (name, why, accept) => {
    draw([name])
    expect(within(await screen.findByTestId('asked-because')).getByText(why)).toBeTruthy()
    expect(await screen.findByRole('button', { name: accept })).toBeTruthy()
  })

  it.each(['de', 'en'] as const)('has words in %s for every reason and every difference', (locale) => {
    const { asks, differs } = workModeCopy.messages[locale] as { asks: Record<string, string>; differs: Record<string, string> }
    expect(ASK_REASONS.filter((code) => !asks[code])).toEqual([])
    expect(DIFFERENCES.filter((code) => !differs[code])).toEqual([])
  })
})
