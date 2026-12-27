import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { officeComputers, officeNotConnected } from '@/app/dev/_fixtures/office-cad'
import { I18nProvider } from '@/i18n'
import type { CadOfficeUpdates, CadOfficeUpdatesStanding } from '@/lib/cad/update-wire'
import { OfficeComputersCard } from './office-computers'
import { OfficeUpdatesCard } from './office-updates'

const client = (computers = officeComputers): OfficeCadClient => ({
  computers: () => Promise.resolve({ computers, notConnected: officeNotConnected }),
  endComputer: vi.fn(() => Promise.resolve()),
  models: () => Promise.resolve({ models: [], hidden: 0 }),
  pause: vi.fn(() => Promise.resolve()),
  deleteCopies: vi.fn(() => Promise.resolve()),
})
const draw = (card: ReactNode) => render(<I18nProvider initialLocale="de">{card}</I18nProvider>)
const NEWEST = { version: '0.1.0.148', publishedAt: '2026-12-20T10:00:00Z', withdrawn: false }
const standing = (choice: CadOfficeUpdates, newest: CadOfficeUpdatesStanding['newest'] = NEWEST): CadOfficeUpdatesStanding => ({
  choice,
  set: { chosenAt: '2026-12-01T09:00:00Z', by: 'Anna Berger' },
  newest,
})
const saving = () => vi.fn((choice: CadOfficeUpdates) => Promise.resolve(standing(choice)))
const waitingFor = (newerArrives: object, over: object = {}) => [{ ...officeComputers[0], version: '1.0.0', newerVersion: '1.0.1', newerArrives, knownNewest: false, update: null, ...over }] as typeof officeComputers

afterEach(cleanup)

describe('what a computer of the office says of its updates', () => {
  it('says why a new version did not start, and that the computer went back to the one before', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    const [, , fallen] = await screen.findAllByTestId('office-computer')
    expect(fallen).toHaveTextContent('1.0.1 ließ sich nicht übernehmen; der Rechner hat wieder die bisherige Version: sie antwortete nicht rechtzeitig')
  })

  it('does not promise a version that the office holds back, nor one the IT switched off', async () => {
    draw(<OfficeComputersCard seesAll client={client(waitingFor({ by: 'office' }))} />)
    const held = await screen.findByTestId('office-computer-update')
    expect(held).toHaveTextContent('neue Version 1.0.1 wartet auf die Freigabe des Büros')
    expect(held).not.toHaveTextContent('aktualisiert sich selbst')
    cleanup()
    draw(<OfficeComputersCard seesAll client={client(waitingFor({ by: 'off' }, { updatesBy: 'off', updatesItself: false }))} />)
    expect((await screen.findByTestId('office-computer-update')).textContent).toBe('Ihre IT hat Updates abgeschaltet · neue Version 1.0.1 kommt nur, wenn Ihre IT sie installiert')
  })
})

describe('when the computers of the office take a new version', () => {
  it('saves a wait of some days, as many as were typed', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'automatic' })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('radio', { name: '7 Tage nach dem Erscheinen' }))
    fireEvent.change(screen.getByTestId('office-updates-days'), { target: { value: '14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'delayed', delayDays: 14 }))
  })

  it('lets the newest version through once the office waits for its yes, and then says it did', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'manual', approvedVersion: '0.1.0.120' })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('button', { name: '0.1.0.148 freigeben' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'manual', approvedVersion: '0.1.0.148' }))
    expect(await screen.findByText('Das Büro hat 0.1.0.148 freigegeben.')).toBeInTheDocument()
  })

  it('offers no yes to a version that was taken back', () => {
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'manual', approvedVersion: null }, { ...NEWEST, withdrawn: true })} canEdit save={saving()} />)
    expect(screen.getByTestId('office-updates-newest')).toHaveTextContent('zurückgezogen, daher nimmt sie kein Rechner')
    expect(screen.queryByRole('button', { name: /freigeben/ })).toBeNull()
  })

  it('tries a new version on the computers ticked first, while the others wait as chosen', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard seesComputers computers={client()} initial={standing({ mode: 'delayed', delayDays: 7 })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('button', { name: 'Erst an einem Rechner ausprobieren' }))
    const [first] = officeComputers
    fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(`^${first.person.name}`) }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'delayed', delayDays: 7, first: [first.id] }))
  })

  it('shows the choice but offers no press, nor computers to try first, to whoever may not manage the settings', () => {
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'delayed', delayDays: 3 })} canEdit={false} save={saving()} />)
    expect(screen.getByRole('radio', { name: '3 Tage nach dem Erscheinen' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Sobald sie erscheint' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Erst an einem Rechner ausprobieren' })).toBeNull()
  })
})
