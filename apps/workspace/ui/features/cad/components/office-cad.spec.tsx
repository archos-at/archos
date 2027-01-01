import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const draw = (card: ReactNode) => render(<I18nProvider initialLocale="de">{card}</I18nProvider>)

describe('the computers of the office', () => {
  it('says what ending stops and what stays, and ends only on the second press', async () => {
    const office = client()
    draw(<OfficeComputersCard seesAll client={office} />)
    fireEvent.click(await screen.findByRole('button', { name: /Lenovo ThinkPad X1 Carbon, Jonas Weiß/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Eine bestätigte Änderung, mit der Archicad dort noch nicht begonnen hat, unterbleibt.')
    expect(dialog).toHaveTextContent('Hat Jonas Weiß das Büro verlassen, entfernen Sie den Zugang zum Büro. Dann gilt auch die Anmeldung im Browser nicht mehr')
    expect(office.endComputer).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Verbindung beenden' }))
    await waitFor(() => expect(office.endComputer).toHaveBeenCalledExactlyOnceWith('computer-2'))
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
  const unfold = () => fireEvent.click(screen.getByRole('button', { name: 'Was genau kopiert wird, wo es liegt und wie lange' }))

  it('says who sees a copy, how long it stays, that the Archicad file never leaves, and counts what the reader may not see', async () => {
    draw(card(client()))
    unfold()
    await screen.findAllByTestId('office-copied-model')
    expect(screen.getByText(/Wer keinen Zugang zum Projekt hat.*sieht das Modell nicht/)).toBeInTheDocument()
    expect(screen.getByText(/2 weitere Modelle liegen dort, wo Sie nicht hineinsehen dürfen/)).toBeInTheDocument()
    expect(screen.getByText(/^Die Fassungen bleiben im Projekt, auch die von den Rechnern dieser Person\./)).toBeInTheDocument()
    expect(screen.getByText(/^Die Archicad-Datei selbst \(\.pln\) verlässt den Rechner nie\. Auch Pläne, Layouts, Texte und Bemaßungen kommen nicht mit\. In der Kopie fehlen außerdem Nennmaße/)).toBeInTheDocument()
    expect(screen.getByText(/ausgeblendeten Ebenen werden mitgeschickt und gespeichert, stehen aber nicht in der Datei/)).toBeInTheDocument()
  })

  it('keeps the name of every model inside what is marked as model content, its copy switch too', async () => {
    draw(card(client()))
    await screen.findAllByTestId('office-copied-model')
    expect(namedOutsideModelContent(officeModels.map(({ name }) => name))).toEqual([])
  })

  it('switches the office and one model', async () => {
    const office = client()
    const save = vi.fn((on: boolean): Promise<ModelSharingStanding> => Promise.resolve({ on, choice: { kind: 'recorded', at: '2026-12-20T08:00:00Z', by: 'Anna Erste' } }))
    draw(card(office, { save }))
    fireEvent.click(await screen.findByRole('switch', { name: /Lindengasse 12, Einreichung/ }))
    await waitFor(() => expect(office.pause).toHaveBeenCalledExactlyOnceWith(officeModels[0].project.id, officeModels[0].id, true))
    fireEvent.click(screen.getByRole('switch', { name: 'Modelle ins Projekt kopieren' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith(false))
  })

  it('deletes only after it said that everything goes for good', async () => {
    const office = client()
    draw(card(office))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Fassungen löschen' }))[0])
    const dialog = await screen.findByRole('dialog')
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
