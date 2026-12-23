import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { OfficeRolloutCard } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null }
const MACOS: CadInstaller = { system: 'macos', signed: true, fileName: 'setup.pkg', address: 'https://files.example.test/setup.pkg', version: null }

const card = (...installers: CadInstaller[]) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <OfficeRolloutCard installers={installers} />
    </I18nProvider>
  )
const text = () => screen.getByTestId('cad-rollout-text').textContent ?? ''
const clipboard = (writeText: (value: string) => Promise<void>) =>
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })

afterEach(cleanup)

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
    const first = screen.getByTestId('cad-rollout-before')
    expect(first.textContent).toContain('wird es von selbst dorthin kopiert')
    expect(screen.getByRole('link', { name: /wie Sie es abschalten/ }).getAttribute('href')).toBe('/app/organization/cad')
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
