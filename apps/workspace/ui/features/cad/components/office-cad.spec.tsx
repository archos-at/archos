import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/adapters/api/api-error'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { officeComputers, officeModels, officeNotConnected } from '@/app/dev/_fixtures/office-cad'
import { I18nProvider } from '@/i18n'
import { namedOutsideModelContent } from '@/test-utils/model-content'
import type { ModelSharingStanding } from '@/lib/organizations/organization-wire'
import { OfficeCopyingProvider } from '../hooks/office-copying'
import { OfficeComputersCard } from './office-computers'
import { OfficeCopiesCard } from './office-copies'

const client = (over: Partial<OfficeCadClient> = {}): OfficeCadClient => ({
  computers: () => Promise.resolve({ computers: officeComputers, notConnected: officeNotConnected }),
  endComputer: vi.fn(() => Promise.resolve()),
  models: () => Promise.resolve({ models: officeModels, hidden: 2 }),
  pause: vi.fn(() => Promise.resolve()),
  deleteCopies: vi.fn(() => Promise.resolve()),
  ...over,
})
const draw = (card: ReactNode) =>
  render(
    <I18nProvider initialLocale="de">
      {card}
    </I18nProvider>
  )

describe('the computers of the office', () => {
  it('names the person, the computer as it says on the lid, when it was seen and its projects', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    const [, stolen] = await screen.findAllByTestId('office-computer')
    expect(stolen).toHaveTextContent('Jonas Weiß')
    expect(stolen).toHaveTextContent('Lenovo ThinkPad X1 Carbon · Windows · Rechnername „NB-0417“')
    expect(stolen).toHaveTextContent('Zuletzt gesehen')
    expect(stolen).toHaveTextContent('Zuletzt offen: Wohnbau Lindengasse, 1 Projekt, das Sie nicht öffnen dürfen')
  })

  it('says what ending stops, what stays and what to do afterwards, in that order, and ends only on the second press', async () => {
    const office = client()
    draw(<OfficeComputersCard seesAll client={office} />)
    fireEvent.click(await screen.findByRole('button', { name: /Lenovo ThinkPad X1 Carbon, Jonas Weiß/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Lenovo ThinkPad X1 Carbon · Windows · Rechnername „NB-0417“, Jonas Weiß')
    expect(dialog).toHaveTextContent('Eine bestätigte Änderung, mit der Archicad dort noch nicht begonnen hat, unterbleibt.')
    expect(dialog.textContent).toMatch(
      /Das hört sofort auf.*Das bleibtJonas Weiß bleibt im Büro und arbeitet im Browser weiter wie bisher\.Die Archicad-Dateien auf dem Rechner und die Fassungen, die schon im Projekt liegen\..*Danach/
    )
    expect(dialog).toHaveTextContent(/Wer an diesem Rechner wieder mit .+ arbeiten will, meldet sich dort in Archicad neu an\. Das kann auch Jonas Weiß\./)
    expect(dialog).toHaveTextContent('Hat Jonas Weiß das Büro verlassen, entfernen Sie den Zugang zum Büro. Dann gilt auch die Anmeldung im Browser nicht mehr')
    expect(within(dialog).getByRole('link', { name: 'Personen & Zugriff' })).toHaveAttribute('href', '/app/organization/access')
    expect(office.endComputer).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Verbindung beenden' }))
    await waitFor(() => expect(office.endComputer).toHaveBeenCalledExactlyOnceWith('computer-2'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says which version of what a computer has, and when a newer one is there for it', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    const [current, older] = await screen.findAllByTestId('office-computer')
    expect(current).toHaveTextContent(/in Archicad 1\.0\.0 · keine neuere Version vorhanden/)
    expect(older).toHaveTextContent(/in Archicad 0\.9\.2.*neue Version 1\.0\.0 ist da, Ihre IT installiert sie/)
  })

  it('calls a build later than the last release a preview of it, not the newest', async () => {
    const [current] = officeComputers
    const preview = { ...current, version: '1.0.3', previewAfter: '1.0.0' }
    draw(<OfficeComputersCard seesAll client={client({ computers: () => Promise.resolve({ computers: [preview], notConnected: [] }) })} />)
    const computer = await screen.findByTestId('office-computer')
    expect(computer).toHaveTextContent('in Archicad 1.0.3 · eine Vorabversion, neuer als die zuletzt erschienene 1.0.0; sie bleibt, bis eine neuere erscheint')
    expect(computer).not.toHaveTextContent('keine neuere Version vorhanden')
  })

  it('names the Archicad each computer reported, as the page says it does, and nothing where it reported none', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    const [current, older, third] = await screen.findAllByTestId('office-computer')
    expect(current).toHaveTextContent('Archicad 30')
    expect(older).toHaveTextContent('Archicad 27, 28')
    expect(within(third).queryByText(/^Archicad \d/)).toBeNull()
  })

  it('says what else can call something out of date, and what to do about each', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    await screen.findAllByTestId('office-computer')
    fireEvent.click(screen.getByRole('button', { name: 'Meldet Archicad oder die Erweiterung Tapir selbst ein Update?' }))
    const others = screen.getByTestId('office-computers-others')
    expect(others).toHaveTextContent(/Tapir ist die kostenlose, offene Erweiterung von Enzyme APD, über die .+ mit Archicad spricht; an Enzyme APD geht nichts\. Meldet Tapir eine neue Version, hat Tapir von sich aus bei GitHub nachgesehen, der Website, auf der Enzyme APD Tapir veröffentlicht\. Lassen Sie dieses Update aus/)
    expect(others).toHaveTextContent(/Bietet Archicad selbst ein Update an, kommt das von Graphisoft, dem Hersteller von Archicad, und Ihre IT entscheidet darüber wie bisher/)
  })

  it('leads the reader to their own sign-ins when the computer is theirs', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    fireEvent.click((await screen.findAllByRole('button', { name: /Verbindung beenden/ }))[0])
    expect(await screen.findByRole('link', { name: 'Zu Ihren aktiven Sitzungen' })).toHaveAttribute('href', '/app/profile#sessions')
  })

  it('keeps the question open and says so when ending failed', async () => {
    draw(<OfficeComputersCard seesAll client={client({ endComputer: () => Promise.reject(new ApiRequestError('x', 500)) })} />)
    fireEvent.click((await screen.findAllByRole('button', { name: /Verbindung beenden/ }))[1])
    fireEvent.click(await screen.findByTestId('cad-machine-disconnect-confirm'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('names who has not connected a computer yet, and shortens a long list', async () => {
    const line = async (notConnected: typeof officeNotConnected) => {
      const { unmount } = draw(<OfficeComputersCard seesAll client={client({ computers: () => Promise.resolve({ computers: officeComputers, notConnected }) })} />)
      await screen.findAllByTestId('office-computer')
      const words = screen.queryByTestId('office-not-connected')?.textContent ?? null
      unmount()
      return words
    }
    expect(await line(officeNotConnected)).toBe('Noch nicht verbunden: Clara Huber, David Novak, Eva Steiner')
    expect(await line([])).toBeNull()
    const many = Array.from({ length: 15 }, (_, at) => ({ id: `p-${at}`, name: `P${at}` }))
    expect(await line(many)).toMatch(/^Noch nicht verbunden: P0, .*P11 und 3 weitere$/)
  })

  it('asks for nothing on behalf of somebody who does not manage the people', () => {
    const computers = vi.fn(() => Promise.resolve({ computers: [], notConnected: [] }))
    draw(<OfficeComputersCard seesAll={false} client={client({ computers })} />)
    expect(screen.getByRole('link', { name: 'Archicad auf Ihren Rechnern' })).toHaveAttribute('href', '/app/profile#cad-connection')
    expect(computers).not.toHaveBeenCalled()
  })
})

describe('what is copied from the models', () => {
  const card = (office: OfficeCadClient, over: { canEdit?: boolean; save?: (on: boolean) => Promise<ModelSharingStanding> } = {}) => (
    <OfficeCopyingProvider initial={{ on: true, choice: { kind: 'default' } }} canEdit={over.canEdit ?? true} save={over.save ?? ((on) => Promise.resolve({ on, choice: { kind: 'default' } }))}>
      <OfficeCopiesCard storedIn="Wien" client={office} />
    </OfficeCopyingProvider>
  )

  it('says what, where, who and since when, and counts what the reader may not see', async () => {
    draw(card(client()))
    fireEvent.click(screen.getByRole('button', { name: 'Was genau kopiert wird, wo es liegt und wie lange' }))
    const [model] = await screen.findAllByTestId('office-copied-model')
    expect(model).toHaveTextContent('Projekt „Wohnbau Lindengasse“ in')
    expect(model).toHaveTextContent(/Erste Fassung vom \d/)
    expect(within(model).getByRole('link', { name: '14 Fassungen ansehen' })).toHaveAttribute('href', expect.stringContaining('/files?doc='))
    expect(screen.getByText(/auch auf ausgeblendeten Ebenen/)).toBeInTheDocument()
    expect(screen.getByText(/Wer keinen Zugang zum Projekt hat.*sieht das Modell nicht/)).toBeInTheDocument()
    expect(screen.getByText(/2 weitere Modelle liegen dort, wo Sie nicht hineinsehen dürfen/)).toBeInTheDocument()
  })

  it('keeps the name of every model inside what is marked as model content, its copy switch too', async () => {
    draw(card(client()))
    await screen.findAllByTestId('office-copied-model')
    expect(namedOutsideModelContent(officeModels.map(({ name }) => name))).toEqual([])
  })

  it('says how long versions stay, what ends them, and that they stay when a person leaves', async () => {
    draw(card(client()))
    fireEvent.click(screen.getByRole('button', { name: 'Was genau kopiert wird, wo es liegt und wie lange' }))
    await screen.findAllByTestId('office-copied-model')
    expect(screen.getByText(/^Von selbst gelöscht werden nur Zwischenstände: .* Diese bleiben, bis jemand sie löscht oder das Projekt gelöscht wird\./)).toBeInTheDocument()
    expect(screen.getByText('Wenn jemand geht')).toBeInTheDocument()
    expect(screen.getByText(/^Die Fassungen bleiben im Projekt, auch die von den Rechnern dieser Person\./)).toBeInTheDocument()
  })

  it('says the office switch holds for every model, and names the one switch of a single model, at its project below', async () => {
    draw(card(client()))
    await screen.findAllByTestId('office-copied-model')
    expect(screen.getByTestId('model-sharing')).toHaveTextContent(
      'Ein einzelnes Modell schalten Sie unten bei seinem Projekt aus, mit dem Schalter „Ins Projekt kopieren“. Er steht dort, sobald ein Rechner das Modell dorthin kopiert'
    )
  })

  it('shows a model in two projects once, the projects beneath it, and says where new versions go', async () => {
    const inBoth = [officeModels[0], { ...officeModels[0], id: 'other', project: { id: 'p-2', name: 'BIM-Referenzmodell' }, standing: { ...officeModels[0].standing, copying: { kind: 'not-sent' as const } } }]
    draw(card(client({ models: () => Promise.resolve({ models: inBoth, hidden: 0 }) })))
    const [model] = await screen.findAllByTestId('office-copied-group')
    expect(screen.getAllByTestId('office-copied-group')).toHaveLength(1)
    expect(within(model).getAllByText(officeModels[0].name)).toHaveLength(1)
    const [sent, left] = within(model).getAllByTestId('office-copied-model')
    expect(sent).toHaveTextContent('Projekt „Wohnbau Lindengasse“ in')
    expect(left).toHaveTextContent('Projekt „BIM-Referenzmodell“ in')
    expect(model).toHaveTextContent('in 2 Projekten')
    expect(within(model).getByTestId('office-copied-where-new')).toHaveTextContent('Nur das Projekt „Wohnbau Lindengasse“ bekommt neue Fassungen: Archicad schickt die 3D-Kopie als IFC nur dorthin. Im anderen Projekt bleiben die älteren Fassungen.')
    expect(within(sent).getByRole('switch', { name: '„Lindengasse 12, Einreichung“ ins Projekt „Wohnbau Lindengasse“ kopieren' })).toBeInTheDocument()
    expect(within(left).queryByRole('switch')).toBeNull()
    expect(left).toHaveTextContent('Kein Rechner schickt eine 3D-Kopie aus Archicad in dieses Projekt.')
  })

  it('names every project new versions go to, and says so where they go to none', async () => {
    const elsewhere = { ...officeModels[0], id: 'other', project: { id: 'p-2', name: 'BIM-Referenzmodell' } }
    draw(card(client({ models: () => Promise.resolve({ models: [officeModels[0], elsewhere], hidden: 0 }) })))
    expect(await screen.findByTestId('office-copied-where-new')).toHaveTextContent('Die Projekte „Wohnbau Lindengasse“ und „BIM-Referenzmodell“ bekommen neue Fassungen. Jeder Rechner schickt die 3D-Kopie als IFC in das Projekt, mit dem er das Modell verknüpft hat.')
    expect(screen.getAllByRole('switch', { name: /ins Projekt „.+“ kopieren/ })).toHaveLength(2)
    cleanup()
    const nowhere = [officeModels[0], elsewhere].map((place) => ({ ...place, standing: { ...place.standing, copying: { kind: 'not-sent' as const } } }))
    draw(card(client({ models: () => Promise.resolve({ models: nowhere, hidden: 0 }) })))
    expect(await screen.findByTestId('office-copied-where-new')).toHaveTextContent('Keines dieser Projekte bekommt neue Fassungen, denn kein Rechner schickt mehr eine 3D-Kopie dorthin. Die Fassungen, die schon da sind, bleiben erhalten.')
    expect(screen.queryAllByRole('switch', { name: /ins Projekt „.+“ kopieren/ })).toEqual([])
  })

  it('promises new versions to no project whose copying is switched off', async () => {
    const paused = { ...officeModels[0], standing: { ...officeModels[0].standing, copying: { kind: 'paused' as const, since: '2026-12-20T08:00:00Z', by: null } } }
    const left = { ...officeModels[0], id: 'other', project: { id: 'p-2', name: 'BIM-Referenzmodell' }, standing: { ...officeModels[0].standing, copying: { kind: 'not-sent' as const } } }
    draw(card(client({ models: () => Promise.resolve({ models: [paused, left], hidden: 0 }) })))
    expect(await screen.findByTestId('office-copied-where-new')).toHaveTextContent('Gerade bekommt keines dieser Projekte neue Fassungen: Im Projekt „Wohnbau Lindengasse“ ist das Kopieren ausgeschaltet. Die Fassungen, die schon da sind, bleiben erhalten.')
  })

  it('switches the office and one model', async () => {
    const office = client()
    const save = vi.fn((on: boolean): Promise<ModelSharingStanding> => Promise.resolve({ on, choice: { kind: 'recorded', at: '2026-12-20T08:00:00Z', by: 'Anna Erste' } }))
    draw(card(office, { save }))
    fireEvent.click(await screen.findByRole('switch', { name: /Lindengasse 12, Einreichung/ }))
    await waitFor(() => expect(office.pause).toHaveBeenCalledExactlyOnceWith(officeModels[0].project.id, officeModels[0].id, true))
    fireEvent.click(screen.getByRole('switch', { name: 'Modelle ins Projekt kopieren' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(false))
    await waitFor(() => expect(screen.getByTestId('office-copying-choice')).toHaveTextContent(/^Für das ganze Büro ausgeschaltet seit .*, von Anna Erste\.$/))
  })

  it('says that the Archicad file itself never leaves, only a 3D copy as IFC', async () => {
    draw(card(client()))
    fireEvent.click(screen.getByRole('button', { name: 'Was genau kopiert wird, wo es liegt und wie lange' }))
    await screen.findAllByTestId('office-copied-model')
    expect(screen.getByText('Die Archicad-Datei selbst (.pln) verlässt den Rechner nie. Auch Pläne, Layouts, Texte und Bemaßungen kommen nicht mit.')).toBeInTheDocument()
  })

  it('says of the office switch that it stands as it came, until somebody turns it', async () => {
    draw(card(client()))
    await screen.findAllByTestId('office-copied-model')
    expect(screen.getByTestId('office-copying-choice')).toHaveTextContent('Eingeschaltet, so ist es voreingestellt. Umgelegt hat den Schalter noch niemand.')
  })

  it('deletes only after it said that everything goes for good', async () => {
    const office = client()
    draw(card(office))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Fassungen löschen' }))[0])
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('mit allen Fassungen und Anmerkungen')
    expect(dialog).toHaveTextContent('nicht rückgängig')
    expect(office.deleteCopies).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Endgültig löschen' }))
    await waitFor(() => expect(office.deleteCopies).toHaveBeenCalledExactlyOnceWith(officeModels[0].project.id, officeModels[0].id))
  })

  it('says that a legal hold keeps the file', async () => {
    draw(card(client({ deleteCopies: () => Promise.reject(new ApiRequestError('held', 409, 'legal_hold')) })))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Fassungen löschen' }))[0])
    fireEvent.click(await screen.findByTestId('office-copies-delete-confirm'))
    expect(await screen.findByText(/für einen Rechtsfall gesperrt/)).toBeInTheDocument()
  })

  it('offers no press where the reader may only read', async () => {
    draw(card(client({ models: () => Promise.resolve({ models: [{ ...officeModels[0], mayDelete: false }], hidden: 0 }) }), { canEdit: false }))
    const model = await screen.findByTestId('office-copied-model')
    expect(within(model).queryByRole('switch')).toBeNull()
    expect(within(model).queryByRole('button')).toBeNull()
    expect(screen.getByRole('switch')).toBeDisabled()
  })
})
