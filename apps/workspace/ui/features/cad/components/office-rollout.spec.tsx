import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { CadInstaller, OfficeFacts } from '@/lib/cad/setup-wire'
import type { ModelSharingStanding } from '@/lib/organizations/organization-wire'
import type { ProviderKeeping } from '@/lib/model-config/provider-keeping'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { OfficeCopyingProvider } from '../hooks/office-copying'
import installOutcome from '../../../../../../contracts/cad-install-outcome.json'
import { OfficeRolloutCard } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: '0a'.repeat(32) }
const MACOS: CadInstaller = { system: 'macos', signed: true, fileName: 'setup.pkg', address: 'https://files.example.test/setup.pkg', version: null, sha256: null }
const TWO_COMPANIES: OfficeFacts['models'] = {
  makers: [{ company: 'Anthropic', seatCountryId: 'US' }, { company: 'Mistral AI', seatCountryId: 'FR' }],
  modelsWithoutMaker: [],
}
const GATEWAY: OfficeFacts['gateway'] = { company: 'Gate, Inc.', seatCountryId: 'US' }
const DEFAULT: ModelSharingStanding = { on: true, choice: { kind: 'default' } }

const card = (installers: CadInstaller[], keeping: ProviderKeeping = { kind: 'met' }) => {
  render(
    <I18nProvider initialLocale="de">
      <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
        <OfficeCopyingProvider initial={DEFAULT} canEdit save={(on) => Promise.resolve({ on, choice: { kind: 'default' } })}>
          <OfficeRolloutCard installers={installers} facts={{ storedIn: 'Wien', keeping, models: TWO_COMPANIES, gateway: GATEWAY }} />
        </OfficeCopyingProvider>
      </AppConfigProvider>
    </I18nProvider>
  )
  for (const name of [/^Für das ganze Büro einrichten/, 'Was genau kopiert wird, wo es liegt und wie lange']) {
    const fold = screen.queryByRole('button', { name })
    if (fold?.getAttribute('aria-expanded') === 'false') fireEvent.click(fold)
  }
}
const text = () => {
  if (!screen.queryByTestId('cad-rollout-text')) fireEvent.click(screen.getByRole('button', { name: 'Text zuerst lesen' }))
  return screen.getByTestId('cad-rollout-text').textContent ?? ''
}
const all = () => screen.getByTestId('cad-rollout-card').textContent ?? ''
const places = () => within(screen.getByTestId('cad-rollout-where')).getAllByRole('listitem').map((place) => place.textContent ?? '')

afterEach(cleanup)

describe('what the office sends its IT', () => {
  it('says how to install, check and remove the file without anybody at the computer', () => {
    card([WINDOWS])
    for (const command of [`setup.exe /VERYSILENT /WORKSPACE=${window.location.origin}`, 'certutil -hashfile setup.exe SHA256', 'in Archicad\\remove.exe" /VERYSILENT'])
      expect(text()).toContain(command)
  })

  it('warns only of a file that is not signed, and names no checksum where the deployment gave none', () => {
    card([WINDOWS, MACOS])
    expect(text()).toContain('Die Windows-Datei ist noch nicht signiert')
    expect(text()).not.toContain('Die Mac-Datei ist noch nicht signiert')
    expect(screen.getAllByTestId('cad-installer-warning')).toHaveLength(1)
    cleanup()
    card([{ ...WINDOWS, signed: true, sha256: null }])
    expect(screen.queryByTestId('cad-installer-warning')).toBeNull()
    expect(text()).not.toMatch(/Prüfsumme|certutil/)
  })

  it('says what never leaves with a report, and whether the providers keep anything, by the settings of this office', () => {
    card([WINDOWS])
    const [, workspace, provider] = places()
    expect(workspace).toContain('Nie dabei: was in den Modellen ist, Namen und Texte aus Projekten, Ihre Fragen und die Antworten.')
    expect(provider).toContain('Die KI-Anbieter behalten nichts von Ihrem Büro.')
    cleanup()
    card([WINDOWS], { kind: 'allowed' })
    expect(all()).toContain('Die KI-Anbieter dürfen behalten, was Ihr Büro ihnen schickt')
    expect(all()).not.toContain('behalten nichts')
  })

  it('names every company a question passes, the makers and the gateway between, and the country each is from', () => {
    card([WINDOWS])
    expect(places()[2]).toMatch(/Ihr Büro nutzt derzeit KI-Modelle von Anthropic \(Vereinigte Staaten\) und Mistral AI \(Frankreich\)\.Jede Frage läuft über den Vermittler Gate, Inc\. \(Vereinigte Staaten\), bevor sie zum Anbieter kommt\./)
  })

  it('says that nothing goes to the maker of Tapir, and asks to stop it looking for new versions in every account', () => {
    card([WINDOWS, MACOS])
    expect(text()).toContain('An Enzyme APD geht nichts: Von sich aus fragt Tapir höchstens bei GitHub')
    expect(text()).toContain('in Archicad\\set_tapir_online_checks.ps1"')
    expect(text()).toContain('  osascript -l JavaScript "/Library/Application Support/WorkspacePanel/set_tapir_online_checks.js"')
  })

  it('tells the IT how to hold new versions back or switch them off, and how to keep reports to failures or nothing', () => {
    card([WINDOWS, MACOS])
    expect(text()).toMatch(/reg add "HKLM\\SOFTWARE\\Policies\\[^\\]+\\WorkspacePanel" \/v Updates \/t REG_SZ \/d off \/f/)
    expect(text()).toMatch(/Einstellung „Telemetry“: „on“ .*„errors“ \(nur was schiefging\) oder „off“/)
  })

  it('explains every code the Windows installer ends with, and that a closed Archicad is what 1618 waits for', () => {
    card([WINDOWS])
    const { archicad_open: archicadOpen, no_archicad: noArchicad, unsuitable_tapir: unsuitableTapir } = installOutcome.windowsExitCodes
    const said = (code: number) => new RegExp(`(?:^|\\D)${code}: ([^:]*)`).exec(text().slice(text().indexOf('Windows: Der Befehl endet mit 0')))?.[1]
    for (const code of new Set(Object.values(installOutcome.windowsExitCodes))) if (code !== 0) expect(said(code), `code ${code}`).toBeTruthy()
    expect(said(archicadOpen)).toContain('läuft noch')
    expect(said(noArchicad)).not.toContain('läuft noch')
    expect(said(unsuitableTapir)).toContain('installiert, aber')
    expect(text()).toContain(installOutcome.windowsLog)
  })

  it('tells the IT of a Mac that 0 can still leave a Tapir that does not fit, where that shows and how to renew it', () => {
    card([MACOS])
    expect(text()).toContain(`${installOutcome.macos} steht „unsuitable_tapir“`)
    expect(text()).toContain('sudo touch "/Library/Application Support/WorkspacePanel/renew-tapir"')
  })

  it('copies the text it shows', async () => {
    const written = vi.fn((_: string) => Promise.resolve())
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: written }, configurable: true })
    card([WINDOWS])
    fireEvent.click(screen.getByRole('button', { name: 'Text kopieren' }))
    await screen.findByText(/^Kopiert\./)
    expect(written).toHaveBeenCalledWith(text())
  })
})
