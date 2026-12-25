import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { officeComputers, officeNotConnected } from '@/app/dev/_fixtures/office-cad'
import { I18nProvider } from '@/i18n'
import type { CadOfficeUpdates, CadOfficeUpdatesStanding } from '@/lib/cad/update-wire'
import { OfficeComputersCard } from './office-computers'
import { OfficeUpdatesCard } from './office-updates'

const client = (): OfficeCadClient => ({
  computers: () => Promise.resolve({ computers: officeComputers, notConnected: officeNotConnected }),
  endComputer: vi.fn(() => Promise.resolve()),
  models: () => Promise.resolve({ models: [], hidden: 0 }),
  pause: vi.fn(() => Promise.resolve()),
  deleteCopies: vi.fn(() => Promise.resolve()),
})
const draw = (card: ReactNode, locale: 'de' | 'en' = 'de') =>
  render(
    <I18nProvider initialLocale={locale} fixedLocale>
      {card}
    </I18nProvider>
  )
const standing = (choice: CadOfficeUpdates, newest: CadOfficeUpdatesStanding['newest'] = { version: '0.1.0.148', publishedAt: '2026-12-20T10:00:00Z', withdrawn: false }): CadOfficeUpdatesStanding => ({
  choice,
  set: { chosenAt: '2026-12-01T09:00:00Z', by: 'Anna Berger' },
  newest,
})
const saving = (answer: (choice: CadOfficeUpdates) => CadOfficeUpdatesStanding = (choice) => standing(choice)) =>
  vi.fn((choice: CadOfficeUpdates) => Promise.resolve(answer(choice)))

afterEach(cleanup)

describe('what a computer of the office says of its updates', () => {
  it('says whether it updates itself, what it runs since when, and why a new version did not start', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />)
    const [current, older, fallen] = await screen.findAllByTestId('office-computer')
    expect(current).toHaveTextContent(/aktualisiert sich selbst · hat 1\.0\.0 seit/)
    expect(older).toHaveTextContent('neue Versionen installiert Ihre IT')
    expect(older).toHaveTextContent(/in Archicad 0\.9\.2 · neue Version 1\.0\.0 in der Datei für Ihre IT/)
    expect(fallen).toHaveTextContent(
      'aktualisiert sich selbst · 1.0.1 startete nicht richtig; der Rechner hat wieder die installierte Version: sie antwortete nicht rechtzeitig'
    )
  })

  it('says the new version is on its way while the connector took it and the installer has yet to bring it', async () => {
    const [current] = officeComputers
    const halfway = { ...current, version: '1.0.0', newerVersion: '1.0.1', knownNewest: false, update: { version: '1.0.1', part: 'connector' as const, outcome: 'started' as const, reason: null, at: '2026-12-24T10:00:00Z' } }
    draw(<OfficeComputersCard seesAll client={{ ...client(), computers: () => Promise.resolve({ computers: [halfway], notConnected: [] }) }} />)
    expect(await screen.findByTestId('office-computer-update')).toHaveTextContent('aktualisiert sich selbst · neue Version 1.0.1 kommt von selbst')
  })

  it('says it in English too', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />, 'en')
    const [, older, fallen] = await screen.findAllByTestId('office-computer')
    expect(older).toHaveTextContent('your IT installs new versions')
    expect(fallen).toHaveTextContent('1.0.1 did not start properly; it runs the installed version again: it did not answer in time')
  })
})

describe('when the computers of the office take a new version', () => {
  it('saves a wait of some days, as many as were typed', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard initial={standing({ mode: 'automatic' })} canEdit save={save} />)
    expect(screen.getByTestId('office-updates-newest')).toHaveTextContent(/Neueste Version: 0\.1\.0\.148, erschienen/)
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: 'Einige Tage nach dem Erscheinen' }))
    fireEvent.change(screen.getByTestId('office-updates-days'), { target: { value: '14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'delayed', delayDays: 14 }))
  })

  it('lets the newest version through once the office waits for its yes, and then says it did', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard initial={standing({ mode: 'manual', approvedVersion: '0.1.0.120' })} canEdit save={save} />)
    expect(screen.getByText('Bis dahin erfährt das Büro im Posteingang von jedem Rechner, der eine ältere Version hat.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '0.1.0.148 freigeben' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'manual', approvedVersion: '0.1.0.148' }))
    expect(await screen.findByText('Das Büro hat 0.1.0.148 freigegeben.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '0.1.0.148 freigeben' })).toBeNull()
  })

  it('offers no yes to a version that was taken back', () => {
    draw(<OfficeUpdatesCard initial={standing({ mode: 'manual', approvedVersion: null }, { version: '0.1.0.148', publishedAt: '2026-12-20T10:00:00Z', withdrawn: true })} canEdit save={saving()} />)
    expect(screen.getByTestId('office-updates-newest')).toHaveTextContent('Neueste Version: 0.1.0.148, zurückgezogen, daher nimmt sie kein Rechner')
    expect(screen.queryByRole('button', { name: /freigeben/ })).toBeNull()
  })

  it('shows the choice but offers no press to whoever may not manage the settings', () => {
    draw(<OfficeUpdatesCard initial={standing({ mode: 'delayed', delayDays: 3 })} canEdit={false} save={saving()} />)
    expect(screen.getByRole('radio', { name: 'Einige Tage nach dem Erscheinen' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Sobald sie erscheint' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(screen.getByText('Das ändert, wer die Einstellungen des Büros verwalten darf.')).toBeInTheDocument()
    expect(screen.getByText(/Gewählt von Anna Berger/)).toBeInTheDocument()
  })

  it('keeps the choice it had when saving fails', async () => {
    const save = vi.fn(() => Promise.reject(new Error('down')))
    draw(<OfficeUpdatesCard initial={standing({ mode: 'automatic' })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Erst wenn das Büro zustimmt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled()
  })
})
