import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { OfficeRolloutCard } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: '0a'.repeat(32) }
const MACOS: CadInstaller = { system: 'macos', signed: true, fileName: 'setup.pkg', address: 'https://files.example.test/setup.pkg', version: null, sha256: null }

let keepsNothing = true
const card = (...installers: CadInstaller[]) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
        <OfficeRolloutCard installers={installers} facts={{ storedIn: 'Wien', providersKeepNothing: keepsNothing }} />
      </AppConfigProvider>
    </I18nProvider>
  )
const text = () => {
  if (!screen.queryByTestId('cad-rollout-text')) fireEvent.click(screen.getByRole('button', { name: 'Text zuerst lesen' }))
  return screen.getByTestId('cad-rollout-text').textContent ?? ''
}
const all = () => screen.getByTestId('cad-rollout-card').textContent ?? ''
const leadsTo = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href')
const clipboard = (writeText: (value: string) => Promise<void>) =>
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })

afterEach(() => {
  keepsNothing = true
  cleanup()
})

describe('what the office sends its IT', () => {
  it('answers in one text what a technician would ask back', () => {
    card(WINDOWS)
    for (const answer of [
      'Datei laden von https://files.example.test/setup.exe',
      `${window.location.origin}/app/organization/cad#office-copies`,
      `setup.exe /VERYSILENT /WORKSPACE=${window.location.origin}`,
      'Archicad 25 bis 30 ist installiert und geschlossen',
      'Administratorrechte sind nötig, auch wenn eine Person die Datei selbst öffnet. Einmal je Rechner',
      'noch nicht signiert. Wer sie selbst öffnet, sieht ein blaues Fenster',
      `${'0a'.repeat(32)}\n  certutil -hashfile setup.exe SHA256`,
      'Der Befehl endet mit 0',
      'Jede Person meldet sich dort einmal',
      'Aktualisieren:',
      'in Archicad\\remove.exe" /VERYSILENT',
    ])
      expect(text()).toContain(answer)
    expect(text()).not.toContain('Mac')
  })

  it('warns only of a file that is not signed', () => {
    card(WINDOWS, MACOS)
    expect(text()).toContain('Die Windows-Datei ist noch nicht signiert')
    expect(text()).not.toContain('Die Mac-Datei ist noch nicht signiert')
    expect(text()).toContain('uninstall.sh')
  })

  it('shows what Windows asks and what to press, only while the file is not signed', () => {
    card(WINDOWS, MACOS)
    expect(screen.getAllByTestId('cad-installer-warning')).toHaveLength(1)
    expect(screen.getByRole('img', { name: 'Zuerst „Weitere Informationen“, dann „Trotzdem ausführen“' })).toBeTruthy()
    cleanup()
    card({ ...WINDOWS, signed: true })
    expect(screen.queryByTestId('cad-installer-warning')).toBeNull()
    expect(text()).not.toContain('blaues Fenster')
  })

  it('names no checksum where the deployment gave none', () => {
    card({ ...WINDOWS, sha256: null })
    expect(text()).not.toMatch(/Prüfsumme|certutil/)
  })

  it('says what happens at which of three places, by the settings of this very office', () => {
    card(WINDOWS)
    const [computer, workspace, provider, ...more] = within(screen.getByTestId('cad-rollout-where')).getAllByRole('listitem').map((place) => place.textContent)
    expect(more).toEqual([])
    expect(computer).toContain('Die Archicad-Datei bleibt hier.')
    expect(workspace).toMatch(/in Wien.*wird jede neue Fassung von selbst in 3D hierher kopiert.*Ohne Projekt wird nichts kopiert/)
    expect(provider).toMatch(/auch außerhalb der EU.*Nichts davon wird gespeichert oder zum Trainieren verwendet/)
    cleanup()
    keepsNothing = false
    card(WINDOWS)
    expect(all()).toContain('darf der Anbieter sie speichern')
    expect(all()).not.toContain('Trainieren')
  })

  it('says who does what, and how to stop it again', () => {
    card(WINDOWS)
    for (const answer of ['Das machen Sie', 'Auftragsverarbeitungsvertrag', 'Das macht Ihre IT', 'Administratorrechte', 'So beenden Sie es wieder', 'Für den Mac gibt es']) expect(all()).toContain(answer)
    expect(leadsTo('Personen einladen')).toBe('/app/organization/access')
    expect(leadsTo('Einstellungen dazu')).toBe('/app/organization/models')
    expect(leadsTo('Verbindung beenden')).toBe('/app/organization/cad#office-computers')
    expect(leadsTo('Abschalten oder löschen')).toBe('/app/organization/cad#office-copies')
    cleanup()
    card(WINDOWS, MACOS)
    expect(all()).not.toContain('Für den Mac gibt es')
  })

  it('answers both presses', async () => {
    const written = vi.fn((_: string) => Promise.resolve())
    clipboard(written)
    card(WINDOWS)
    fireEvent.click(screen.getByRole('link', { name: 'Datei für Windows laden' }))
    expect(screen.getByText('Die Datei kommt in Ihre Downloads.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Text kopieren' }))
    await screen.findByText(/^Kopiert\./)
    expect(written).toHaveBeenCalledWith(text())
  })

  it('opens and selects the text where the browser refuses to copy', async () => {
    clipboard(() => Promise.reject(new Error('refused')))
    card(WINDOWS)
    fireEvent.click(screen.getByRole('button', { name: 'Text kopieren' }))
    await screen.findByText(/Der Text ist markiert/)
    await waitFor(() => expect(window.getSelection()?.toString()).toContain('/VERYSILENT'))
  })
})
