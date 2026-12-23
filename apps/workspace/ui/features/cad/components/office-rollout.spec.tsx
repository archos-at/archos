import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { OfficeRolloutCard } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null }
const MACOS: CadInstaller = { system: 'macos', signed: true, fileName: 'setup.pkg', address: 'https://files.example.test/setup.pkg', version: null }

let keepsNothing = true
const card = (...installers: CadInstaller[]) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
        <OfficeRolloutCard installers={installers} facts={{ storedIn: 'Wien', providersKeepNothing: keepsNothing }} />
      </AppConfigProvider>
    </I18nProvider>
  )
const text = () => screen.getByTestId('cad-rollout-text').textContent ?? ''
const before = () => screen.getByTestId('cad-rollout-before').textContent ?? ''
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
      `${window.location.origin}/app/organization/cad`,
      `setup.exe /VERYSILENT /WORKSPACE=${window.location.origin}`,
      'Archicad 25 bis 30 ist installiert und geschlossen',
      'Administratorrechte sind nötig, auch wenn eine Person die Datei selbst öffnet. Einmal je Rechner',
      'noch nicht signiert',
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

  it('says before the yes that models are copied, and where to switch that off', () => {
    card(WINDOWS)
    expect(before()).toContain('wird jede neue Fassung von selbst dorthin kopiert. Ohne Projekt wird nichts kopiert.')
    expect(screen.getByRole('link', { name: /wie Sie es abschalten/ }).getAttribute('href')).toBe('/app/organization/cad')
  })

  it('answers what whoever is responsible for the data asks, by the settings of this very office', () => {
    card(WINDOWS)
    for (const answer of ['Wien. Dort liegen Projekte', 'nichts damit trainiert', 'Auftragsverarbeitungsvertrag', 'Einladung', 'Für den Mac gibt es']) expect(before()).toContain(answer)
    cleanup()
    keepsNothing = false
    card(WINDOWS, MACOS)
    expect(before()).toContain('Der Anbieter darf sie')
    expect(before()).not.toContain('trainiert')
    expect(before()).not.toContain('Für den Mac')
  })

  it('answers both presses', async () => {
    const written = vi.fn((_: string) => Promise.resolve())
    clipboard(written)
    card(WINDOWS)
    fireEvent.click(screen.getByRole('link', { name: 'Datei für Windows laden' }))
    expect(screen.getByRole('status').textContent).toContain('Die Datei kommt in Ihre Downloads.')
    fireEvent.click(screen.getByRole('button', { name: 'Text kopieren' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Kopiert.'))
    expect(written).toHaveBeenCalledWith(text())
  })

  it('selects the text where the browser refuses to copy', async () => {
    clipboard(() => Promise.reject(new Error('refused')))
    card(WINDOWS)
    fireEvent.click(screen.getByRole('button', { name: 'Text kopieren' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Der Text ist markiert'))
  })
})
