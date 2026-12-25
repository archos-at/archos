import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { officeComputers, officeNotConnected } from '@/app/dev/_fixtures/office-cad'
import { I18nProvider } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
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
    <I18nProvider initialLocale={locale}>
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
    expect(older).toHaveTextContent('neue Version 1.0.0 ist da, Ihre IT installiert sie')
    expect(fallen).toHaveTextContent(
      'aktualisiert sich selbst · 1.0.1 ließ sich nicht übernehmen; der Rechner hat wieder die bisherige Version: sie antwortete nicht rechtzeitig'
    )
  })

  it('says the new version is on its way while the connector took it and the installer has yet to bring it', async () => {
    const [current] = officeComputers
    const halfway = { ...current, version: '1.0.0', newerVersion: '1.0.1', newerArrives: { by: 'itself' as const }, knownNewest: false, update: { version: '1.0.1', part: 'connector' as const, outcome: 'started' as const, reason: null, at: '2026-12-24T10:00:00Z' } }
    draw(<OfficeComputersCard seesAll client={{ ...client(), computers: () => Promise.resolve({ computers: [halfway], notConnected: [] }) }} />)
    expect(await screen.findByTestId('office-computer-update')).toHaveTextContent('aktualisiert sich selbst · neue Version 1.0.1 kommt von selbst')
  })

  it.each([
    [{ by: 'office' as const }, 'neue Version 1.0.1 wartet auf die Freigabe des Büros'],
    [{ by: 'later' as const, from: '2027-01-05T10:00:00Z' }, /neue Version 1\.0\.1 kommt ab .*5\..* von selbst/],
  ])('does not promise a version that the office holds back (%o)', async (newerArrives, words) => {
    const [current] = officeComputers
    const waiting = { ...current, version: '1.0.0', newerVersion: '1.0.1', newerArrives, knownNewest: false, update: null }
    draw(<OfficeComputersCard seesAll client={{ ...client(), computers: () => Promise.resolve({ computers: [waiting], notConnected: [] }) }} />)
    const said = await screen.findByTestId('office-computer-update')
    expect(said).toHaveTextContent(words)
    expect(said).not.toHaveTextContent('aktualisiert sich selbst')
  })

  it('says that the installer waits for Archicad to close, and the connection program only for its task to end', async () => {
    const [current] = officeComputers
    const staged = (id: string, part: 'connector' | 'installer') => ({ ...current, id, update: { version: '1.0.1', part, outcome: 'staged' as const, reason: null, at: '2026-12-24T10:00:00Z' } })
    draw(<OfficeComputersCard seesAll client={{ ...client(), computers: () => Promise.resolve({ computers: [staged('a', 'connector'), staged('b', 'installer')], notConnected: [] }) }} />)
    const [connector, installer] = await screen.findAllByTestId('office-computer-update')
    expect(connector).toHaveTextContent(/startet, sobald dort keine Aufgabe von .* läuft/)
    expect(installer).toHaveTextContent('wird installiert, sobald Archicad geschlossen ist')
  })

  it.each([
    ['off', { by: 'off' as const }, 'Ihre IT hat Updates abgeschaltet · neue Version 1.0.1 kommt nur, wenn Ihre IT sie installiert'],
    ['automatic', { by: 'installer' as const }, 'neue Version 1.0.1 ist da, Ihre IT installiert sie'],
  ] as const)('promises nothing that will not happen where IT set %s and the version does not come by itself', async (updatesBy, newerArrives, words) => {
    const [current] = officeComputers
    const waiting = { ...current, version: '1.0.0', newerVersion: '1.0.1', newerArrives, knownNewest: false, update: null, updatesBy, updatesItself: false }
    draw(<OfficeComputersCard seesAll client={{ ...client(), computers: () => Promise.resolve({ computers: [waiting], notConnected: [] }) }} />)
    expect((await screen.findByTestId('office-computer-update')).textContent).toBe(words)
  })

  it('brings the list into view again once it has loaded, for a link that landed while the page was still short', async () => {
    const scrolled = vi.fn()
    const scrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this.id)
    }
    window.location.hash = '#office-computers'
    try {
      draw(<OfficeComputersCard seesAll client={client()} />)
      scrolled.mockClear()
      await screen.findAllByTestId('office-computer')
      expect(scrolled.mock.calls).toEqual([['office-computers']])
    } finally {
      window.location.hash = ''
      Element.prototype.scrollIntoView = scrollIntoView
    }
  })

  it('says it in English too', async () => {
    draw(<OfficeComputersCard seesAll client={client()} />, 'en')
    const [, older, fallen] = await screen.findAllByTestId('office-computer')
    expect(older).toHaveTextContent('your IT installs new versions')
    expect(fallen).toHaveTextContent('1.0.1 could not be taken; it runs the previous version again: it did not answer in time')
  })
})

describe('when the computers of the office take a new version', () => {
  it('saves a wait of some days, as many as were typed', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'automatic' })} canEdit save={save} />)
    expect(screen.getByTestId('office-updates-newest')).toHaveTextContent(/Zuletzt erschienen: 0\.1\.0\.148, /)
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled()
    fireEvent.click(screen.getByRole('radio', { name: '7 Tage nach dem Erscheinen' }))
    fireEvent.change(screen.getByTestId('office-updates-days'), { target: { value: '14' } })
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'delayed', delayDays: 14 }))
  })

  it('lets the newest version through once the office waits for its yes, and then says it did', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'manual', approvedVersion: '0.1.0.120' })} canEdit save={save} />)
    expect(screen.getByText(/^Freigeben darf, wer die Einstellungen des Büros verwaltet/)).toHaveTextContent('unter „Postfach“ eine Nachricht')
    expect(screen.getByRole('link', { name: 'Postfach' })).toHaveAttribute('href', '/app/inbox')
    fireEvent.click(screen.getByRole('button', { name: '0.1.0.148 freigeben' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'manual', approvedVersion: '0.1.0.148' }))
    expect(await screen.findByText('Das Büro hat 0.1.0.148 freigegeben.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '0.1.0.148 freigeben' })).toBeNull()
  })

  it('says, one press away, that what IT sets comes first', () => {
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'automatic' })} canEdit save={saving()} />)
    expect(screen.queryByText(/UpdateDelayDays/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Was dabei geschieht' }))
    expect(screen.getByText(/Ein Rechner nimmt eine neue Version erst, wenn die Wahl hier und Ihre IT es beide zulassen; es gilt, was länger wartet\.$/)).toBeInTheDocument()
    expect(screen.getByText(/keine E-Mail, einmal je Rechner und Version/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: collaborationCopy.messages.de.inbox.navLabel })).toHaveAttribute('href', '/app/inbox')
    expect(screen.queryByText(/UpdateDelayDays/)).toBeNull()
  })

  it('tries a new version on the computers ticked first, while the others wait as chosen', async () => {
    const save = saving()
    draw(<OfficeUpdatesCard seesComputers computers={client()} initial={standing({ mode: 'delayed', delayDays: 7 })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('button', { name: 'Erst an einem Rechner ausprobieren' }))
    expect(screen.getByText(/^Angehakte Rechner bekommen jede neue Version, sobald sie erscheint, die übrigen wie oben gewählt\./)).toBeInTheDocument()
    const [first] = officeComputers
    fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(`^${first.person.name}`) }))
    expect(screen.getByRole('button', { name: 'Zuerst an 1 Rechner' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'delayed', delayDays: 7, first: [first.id] }))
  })

  it('keeps the computers that try first when the office says yes to a version', async () => {
    const save = saving()
    const [first] = officeComputers
    draw(<OfficeUpdatesCard seesComputers computers={client()} initial={standing({ mode: 'manual', approvedVersion: null, first: [first.id] })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('button', { name: '0.1.0.148 freigeben' }))
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ mode: 'manual', approvedVersion: '0.1.0.148', first: [first.id] }))
  })

  it('says, while every computer takes a version at once, which choice lets some try it first, and lists none to tick', () => {
    draw(<OfficeUpdatesCard seesComputers computers={client()} initial={standing({ mode: 'automatic' })} canEdit save={saving()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Erst an einem Rechner ausprobieren' }))
    expect(screen.getByText('Bei „Sobald sie erscheint“ bekommen alle Rechner jede neue Version zugleich. Wählen Sie oben „7 Tage nach dem Erscheinen“ oder „Erst wenn das Büro zustimmt“, dann haken Sie hier die Rechner an, die sie zuerst bekommen.')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('offers no computer to try first to whoever does not see the computers', () => {
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'delayed', delayDays: 7 })} canEdit save={saving()} />)
    expect(screen.queryByRole('button', { name: 'Erst an einem Rechner ausprobieren' })).toBeNull()
  })

  it('offers no yes to a version that was taken back', () => {
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'manual', approvedVersion: null }, { version: '0.1.0.148', publishedAt: '2026-12-20T10:00:00Z', withdrawn: true })} canEdit save={saving()} />)
    expect(screen.getByTestId('office-updates-newest')).toHaveTextContent('Zuletzt erschienen: 0.1.0.148, zurückgezogen, daher nimmt sie kein Rechner')
    expect(screen.queryByRole('button', { name: /freigeben/ })).toBeNull()
  })

  it('shows the choice but offers no press to whoever may not manage the settings', () => {
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'delayed', delayDays: 3 })} canEdit={false} save={saving()} />)
    expect(screen.getByRole('radio', { name: '3 Tage nach dem Erscheinen' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Sobald sie erscheint' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(screen.getByText('Das ändert, wer die Einstellungen des Büros verwalten darf.')).toBeInTheDocument()
    expect(screen.getByText(/Gewählt von Anna Berger/)).toBeInTheDocument()
  })

  it('keeps the choice it had when saving fails', async () => {
    const save = vi.fn(() => Promise.reject(new Error('down')))
    draw(<OfficeUpdatesCard seesComputers={false} initial={standing({ mode: 'automatic' })} canEdit save={save} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Erst wenn das Büro zustimmt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeEnabled()
  })
})
