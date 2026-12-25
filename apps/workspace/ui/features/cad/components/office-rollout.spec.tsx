import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import { I18nProvider } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { cadCopy } from '@/i18n/namespaces/cad'
import { copyRule } from '@/lib/cad/copy-rule'
import type { CadInstaller, OfficeFacts } from '@/lib/cad/setup-wire'
import type { ModelSharingStanding } from '@/lib/organizations/organization-wire'
import { createTranslator } from '@/i18n/translate'
import type { ProviderKeeping } from '@/lib/model-config/provider-keeping'
import { CONTACT_EMAIL, PRODUCT_NAME } from '@/lib/brand'
import identity from '@/shared/brand/identity.json'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { OfficeCopyingProvider } from '../hooks/office-copying'
import { OfficeCopiesCard } from './office-copies'
import { OfficeRolloutCard } from './office-rollout'

const WINDOWS: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: '0a'.repeat(32) }
const MACOS: CadInstaller = { system: 'macos', signed: true, fileName: 'setup.pkg', address: 'https://files.example.test/setup.pkg', version: null, sha256: null }

const KEEPS_NOTHING: ProviderKeeping = { kind: 'met' }
let keeping: ProviderKeeping = KEEPS_NOTHING
const MAC_POLICY_DOMAIN = [...identity.domain.split('.').reverse(), 'workspace-panel'].join('.')
const TWO_COMPANIES: OfficeFacts['models'] = {
  makers: [{ company: 'Anthropic', seatCountryId: 'US' }, { company: 'Mistral AI', seatCountryId: 'FR' }],
  modelsWithoutMaker: [],
}
const GATEWAY: OfficeFacts['gateway'] = { company: 'Gate, Inc.', seatCountryId: 'US' }
let models: OfficeFacts['models'] = TWO_COMPANIES
let gateway: OfficeFacts['gateway'] = GATEWAY
const DEFAULT: ModelSharingStanding = { on: true, choice: { kind: 'default' } }
const decided = (on: boolean): Promise<ModelSharingStanding> => Promise.resolve({ on, choice: { kind: 'recorded', at: '2026-12-23T16:51:00Z', by: 'Anna Erste' } })
let copying = { initial: DEFAULT, canEdit: true, save: decided }
const ROLLOUT = /^Für das ganze Büro einrichten/
const unfold = (name: string | RegExp) => {
  const fold = screen.queryByRole('button', { name })
  if (fold?.getAttribute('aria-expanded') === 'false') fireEvent.click(fold)
}
const unfoldAll = () => {
  unfold(ROLLOUT)
  unfold('Was genau kopiert wird, wo es liegt und wie lange')
}
const folded = (...installers: CadInstaller[]) =>
  render(
    <I18nProvider initialLocale="de">
      <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
        <OfficeCopyingProvider {...copying}>
          <OfficeRolloutCard installers={installers} facts={{ storedIn: 'Wien', keeping, models, gateway }} />
        </OfficeCopyingProvider>
      </AppConfigProvider>
    </I18nProvider>
  )
const card = (...installers: CadInstaller[]) => {
  const view = folded(...installers)
  unfoldAll()
  return view
}
const text = () => {
  if (!screen.queryByTestId('cad-rollout-text')) fireEvent.click(screen.getByRole('button', { name: 'Text zuerst lesen' }))
  return screen.getByTestId('cad-rollout-text').textContent ?? ''
}
const all = () => screen.getByTestId('cad-rollout-card').textContent ?? ''
const leadsTo = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href')
const clipboard = (writeText: (value: string) => Promise<void>) =>
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })

afterEach(() => {
  keeping = KEEPS_NOTHING
  models = TWO_COMPANIES
  gateway = GATEWAY
  copying = { initial: DEFAULT, canEdit: true, save: decided }
  cleanup()
})

describe('setting up for the whole office', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('is one line until someone opens it: most people never need it', () => {
    folded(WINDOWS)
    const row = screen.getByRole('button', { name: ROLLOUT })
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(row).toHaveTextContent('Einmal fürs Büro: Ihre IT installiert eine Datei auf jedem Rechner mit Archicad.')
    expect(screen.queryByTestId('cad-rollout')).toBeNull()
    fireEvent.click(row)
    expect(screen.getByTestId('cad-rollout')).toHaveTextContent('Das macht Ihre IT')
  })

  it('is open when a link leads to it, from another page or from this one', async () => {
    window.history.replaceState(null, '', '/app/organization/cad#cad-rollout')
    folded(WINDOWS)
    await waitFor(() => expect(screen.getByTestId('cad-rollout')).toBeInTheDocument())
    cleanup()
    window.history.replaceState(null, '', '/app/organization/cad')
    folded(WINDOWS)
    expect(screen.queryByTestId('cad-rollout')).toBeNull()
    window.history.replaceState(null, '', '/app/organization/cad#cad-rollout')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await waitFor(() => expect(screen.getByTestId('cad-rollout')).toBeInTheDocument())
  })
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
      `${'0a'.repeat(32)}\n\n  certutil -hashfile setup.exe SHA256`,
      'Der Befehl endet mit 0',
      'Jede Person meldet sich dort einmal',
      `holt sich die Person den unter ${window.location.origin}/app/cad, bei „Archicad fragt nach einem Code“`,
      `Aktualisieren: Neue Versionen kommen in der Regel von selbst`,
      `Welcher Rechner welche Version hat: ${window.location.origin}/app/organization/cad#office-computers`,
      'Die Dateien kommen von https://files.example.test.',
      'in Archicad\\remove.exe" /VERYSILENT',
      `die Verbindung dieses Rechners beendet: ${window.location.origin}/app/organization/cad#office-computers`,
      'Welche zurückbleibt:\n  Windows: Wer selbst unter „Installierte Apps“ entfernt oder den Befehl im eigenen Benutzerkonto ausführt, wird abgemeldet. Die Anmeldung jedes anderen Kontos bleibt unter Anmeldeinformationsverwaltung › Windows-Anmeldeinformationen › Generische Anmeldeinformationen: „cad-connector“.',
      `nur ausgehende ${window.location.protocol === 'http:' ? 'HTTP' : 'HTTPS'}-Verbindungen zu ${window.location.origin} auf (Port ${new URL(window.location.origin).port || (window.location.protocol === 'http:' ? '80' : '443')}). Mit Archicad spricht es nur auf demselben Rechner (127.0.0.1). Eingehend muss nichts freigegeben werden.`,
      `Fragen an ${PRODUCT_NAME}: ${CONTACT_EMAIL}`,
      `sonst ist es nicht die Datei von ${PRODUCT_NAME}:`,
    ])
      expect(text()).toContain(answer)
    expect(text()).toMatch(/Für den Mac gibt es .* noch nicht\./)
    expect(text()).not.toMatch(/uninstall|installer -pkg/)
  })

  it('warns only of a file that is not signed', () => {
    card(WINDOWS, MACOS)
    expect(text()).toContain('Die Windows-Datei ist noch nicht signiert')
    expect(text()).not.toContain('Die Mac-Datei ist noch nicht signiert')
    expect(text()).toContain('uninstall.sh')
    expect(text()).toContain('Generische Anmeldeinformationen: „cad-connector“.\n  Mac: Wer beim Entfernen am Bildschirm angemeldet ist, wird abgemeldet. Die Anmeldung jedes anderen Kontos bleibt in der Schlüsselbundverwaltung, Eintrag „cad-connector“.')
  })

  it('shows what Windows asks and what to press, only while the file is not signed', () => {
    card(WINDOWS, MACOS)
    expect(screen.getAllByTestId('cad-installer-warning')).toHaveLength(1)
    expect(screen.getByRole('img', { name: 'Zuerst „Weitere Informationen“, dann „Trotzdem ausführen“' })).toBeTruthy()
    expect(screen.getByTestId('cad-installer-warning').textContent).toMatch(/ist sie von uns\. Ihre IT kann das mit der Prüfsumme im Text nachprüfen\. Auch der Virenschutz kann warnen/)
    cleanup()
    card({ ...WINDOWS, signed: true })
    expect(screen.queryByTestId('cad-installer-warning')).toBeNull()
    expect(text()).not.toContain('blaues Fenster')
  })

  it('names no checksum where the deployment gave none', () => {
    card({ ...WINDOWS, sha256: null })
    expect(text()).not.toMatch(/Prüfsumme|certutil/)
    expect(all()).not.toContain('Prüfsumme')
  })

  it('says what happens at which of three places, by the settings of this very office', () => {
    card(WINDOWS)
    const [computer, workspace, provider, ...more] = within(screen.getByTestId('cad-rollout-where')).getAllByRole('listitem').map((place) => place.textContent)
    expect(more).toEqual([])
    expect(computer).toContain('Die Archicad-Datei bleibt hier.')
    expect(workspace).toMatch(/in Wien.*Ein Modell kommt erst als 3D-Kopie in ein Projekt, wenn die Person, die es in Archicad offen hat, einmal zustimmt\..*seinen Namen, seine Archicad-Version und die Namen der offenen Modelle.*wie [^ ]+ genutzt wird und was schiefging\. Das werten wir mit PostHog aus, einem Unternehmen in den Vereinigten Staaten, gespeichert in Deutschland\. Voreingestellt ist es an.*Ohne Projekt wird nichts kopiert/)
    expect(workspace).toContain('Für alle Rechner schränkt das Büro es weiter unten unter „Was die Rechner melden“ ein, Ihre IT je Rechner')
    expect(provider).toMatch(/auch außerhalb der EU.*Die KI-Anbieter behalten nichts von Ihrem Büro\. Fragen, Dokumente und Antworten werden dort nicht gespeichert/)
    cleanup()
    keeping = { kind: 'allowed' }
    card(WINDOWS)
    expect(all()).toContain('Die KI-Anbieter dürfen behalten, was Ihr Büro ihnen schickt')
    expect(all()).not.toContain('behalten nichts')
  })

  it('says in its one status line, as the AI settings do, that it cannot be checked for every model and that nothing is kept', () => {
    keeping = { kind: 'models-unchecked' }
    card(WINDOWS)
    const provider = within(screen.getByTestId('cad-rollout-where')).getAllByRole('listitem')[2].textContent ?? ''
    expect(provider).toContain(organizationCopy.messages.de.models.keeping.modelsUnchecked)
    expect(provider).not.toMatch(/bei jedem Modell, das Ihr Büro nutzt|So hat es Ihr Büro eingestellt/)
  })

  it('names the models whose questions are refused because no provider of theirs keeps nothing', () => {
    keeping = { kind: 'refused', count: 2, models: ['Jev 1', 'Kor 2'] }
    card(WINDOWS)
    expect(all()).toMatch(/Bild der Ansicht\..*Deshalb sind Jev 1 und Kor 2 gesperrt: Diese Modelle gibt es nur bei Anbietern, die Daten behalten können\. Fragen dafür werden abgelehnt/)
  })

  it('names in plain words every company a question passes, the makers and the gateway between, and the country each is from', () => {
    const provider = () => within(screen.getByTestId('cad-rollout-where')).getAllByRole('listitem')[2].textContent ?? ''
    card(WINDOWS)
    expect(provider()).toMatch(/Bild der Ansicht\.Ihr Büro nutzt derzeit KI-Modelle von Anthropic \(Vereinigte Staaten\) und Mistral AI \(Frankreich\)\.Jede Frage läuft über den Vermittler Gate, Inc\. \(Vereinigte Staaten\), bevor sie zum Anbieter kommt\.Die KI-Anbieter behalten nichts/)
    cleanup()
    models = { makers: [{ company: 'Lab', seatCountryId: null }], modelsWithoutMaker: ['Jev 1.13'] }
    gateway = null
    card(WINDOWS)
    expect(provider()).toContain('Ihr Büro nutzt derzeit KI-Modelle von Lab.Für Jev 1.13 ist kein Unternehmen hinterlegt.')
    expect(provider()).not.toContain('Vermittler')
    cleanup()
    models = null
    gateway = GATEWAY
    card(WINDOWS)
    expect(provider()).not.toContain('KI-Modelle')
    expect(provider()).toMatch(/Bild der Ansicht\.Jede Frage läuft über den Vermittler Gate, Inc\. \(Vereinigte Staaten\)/)
  })

  it('says who does what, and how to stop it again', () => {
    card(WINDOWS)
    for (const answer of ['Das machen Sie', 'Auftragsverarbeitungsvertrag', 'Das macht Ihre IT', 'Administratorrechte', 'So beenden Sie es wieder', 'Für den Mac gibt es']) expect(all()).toContain(answer)
    expect(leadsTo('Personen einladen')).toBe('/app/organization/access')
    expect(leadsTo('Einstellungen dazu')).toBe('/app/organization/models')
    expect(leadsTo('Personen & Zugriff')).toBe('/app/organization/access')
    expect(leadsTo('Verbindung beenden')).toBe('/app/organization/cad#office-computers')
    expect(leadsTo('Abschalten oder löschen')).toBe('/app/organization/cad#office-copies')
    cleanup()
    card(WINDOWS, MACOS)
    expect(all()).not.toContain('Für den Mac gibt es')
  })

  it('makes the first step one that can be finished: a letter that asks for the contract', () => {
    card(WINDOWS)
    const letter = new URL(leadsTo(`E-Mail an ${CONTACT_EMAIL}`) ?? '')
    expect([letter.protocol, letter.pathname]).toEqual(['mailto:', CONTACT_EMAIL])
    expect(letter.searchParams.get('subject')).toBe('Auftragsverarbeitungsvertrag für unser Büro')
    expect(letter.search).not.toMatch(/%7B|\{/)
    expect(letter.searchParams.get('body')).toContain('Bitte schicken Sie uns dafür den Auftragsverarbeitungsvertrag')
  })

  it('names what else is installed, by whom it is made, that it runs as published, and that nothing goes to its maker', () => {
    card(WINDOWS)
    expect(all()).toMatch(/„Tapir“, eine kostenlose Erweiterung für Archicad von der Firma Enzyme APD\. Der Quelltext von Tapir ist öffentlich, und .* nutzt Tapir unverändert/)
    expect(all()).toContain('An Enzyme APD geht nichts: Von sich aus fragt Tapir höchstens bei GitHub, der Website, auf der Enzyme APD Tapir veröffentlicht, nach einer neuen Version, ohne Angaben aus den Modellen des Büros.')
    expect(text()).toContain('An Enzyme APD geht nichts')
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

  it('lets the text be read right where it is copied, before the press that copies it', () => {
    card(WINDOWS)
    const step = (screen.getByText(/^Diesen fertigen Text an Ihre IT schicken/).closest('li') ?? document.body) as HTMLElement
    const read = within(step).getByRole('button', { name: 'Text zuerst lesen' })
    const copy = within(step).getByRole('button', { name: 'Text kopieren' })
    expect(read.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(read)
    const written = within(step).getByTestId('cad-rollout-text')
    expect(written.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens and selects the text where the browser refuses to copy', async () => {
    clipboard(() => Promise.reject(new Error('refused')))
    card(WINDOWS)
    fireEvent.click(screen.getByRole('button', { name: 'Text kopieren' }))
    await screen.findByText(/Der Text ist markiert/)
    await waitFor(() => expect(window.getSelection()?.toString()).toContain('/VERYSILENT'))
  })
})

describe('the decision whether models are copied', () => {
  const steps = () => within(screen.getByRole('heading', { name: 'Das machen Sie' }).parentElement as HTMLElement).getAllByRole('listitem')

  it('is a step of the person who decides, before the IT gets its text, with how it stands and the switch right there', async () => {
    card(WINDOWS)
    const decision = screen.getByTestId('cad-rollout-copying')
    const at = (found: (step: HTMLElement) => boolean) => steps().findIndex(found)
    expect(at((step) => step.contains(decision))).toBeLessThan(at((step) => (step.textContent ?? '').includes('Diesen fertigen Text')))
    expect(decision).toHaveTextContent('Eingeschaltet, so ist es voreingestellt. Umgelegt hat den Schalter noch niemand.')
    expect(decision).toHaveTextContent('Dieser Schalter legt für das ganze Büro fest, ob Modelle aus Archicad in Ihre Projekte kopiert werden dürfen.')
    expect(decision).not.toHaveTextContent('Entscheiden Sie')
    expect(within(decision).getByRole('link', { name: 'Was aus Archicad ins Projekt kopiert wird' })).toHaveAttribute('href', '/app/organization/cad#office-copies')
    fireEvent.click(within(decision).getByRole('switch', { name: 'Modelle ins Projekt kopieren' }))
    await waitFor(() => expect(decision).toHaveTextContent(/Für das ganze Büro ausgeschaltet seit .*, von Anna Erste\./))
    expect(text()).toContain('Danach: Derzeit kommt kein Modell in ein Projekt, das Büro hat es ausgeschaltet:')
  })

  it('is the one decision the switch further down the page shows too', async () => {
    const office: OfficeCadClient = {
      computers: () => Promise.resolve({ computers: [], notConnected: [] }),
      endComputer: () => Promise.resolve(),
      models: () => Promise.resolve({ models: [], hidden: 0 }),
      pause: () => Promise.resolve(),
      deleteCopies: () => Promise.resolve(),
    }
    render(
      <I18nProvider initialLocale="de">
        <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
          <OfficeCopyingProvider {...copying}>
            <OfficeRolloutCard installers={[WINDOWS]} facts={{ storedIn: 'Wien', keeping: KEEPS_NOTHING, models, gateway }} />
            <OfficeCopiesCard storedIn="Wien" client={office} />
          </OfficeCopyingProvider>
        </AppConfigProvider>
      </I18nProvider>
    )
    unfoldAll()
    const switches = () => screen.getAllByRole('switch', { name: 'Modelle ins Projekt kopieren' })
    expect(switches()).toHaveLength(2)
    fireEvent.click(within(screen.getByTestId('cad-rollout-copying')).getByRole('switch'))
    await waitFor(() => expect(switches().map((one) => one.getAttribute('aria-checked'))).toEqual(['false', 'false']))
  })

  it('shows the decision but no press to whoever may not make it', () => {
    copying = { ...copying, initial: { on: false, choice: { kind: 'unrecorded' } }, canEdit: false }
    card(WINDOWS)
    const decision = screen.getByTestId('cad-rollout-copying')
    expect(decision).toHaveTextContent('Ausgeschaltet. Wer den Schalter wann umgelegt hat, wurde damals noch nicht festgehalten.')
    expect(within(decision).getByRole('switch')).toBeDisabled()
    expect(text()).toContain('das Büro hat es ausgeschaltet')
  })
})

describe('new versions, later', () => {
  it('tells the office they arrive by themselves, and that the inbox, not an e-mail, tells of a computer that cannot take one', () => {
    card(WINDOWS)
    const updates = screen.getByTestId('cad-rollout-updates')
    expect(updates).toHaveTextContent('Sie kommen in der Regel von selbst')
    expect(updates).toHaveTextContent(`bekommen alle, die die Personen verwalten, eine Nachricht im ${collaborationCopy.messages.de.inbox.navLabel}, keine E-Mail, einmal je Rechner und Version.`)
    expect(within(updates).getByRole('link', { name: collaborationCopy.messages.de.inbox.navLabel })).toHaveAttribute('href', '/app/inbox')
    expect(updates).toHaveTextContent('Keine Nachricht kommt, wenn Ihre IT Updates abgeschaltet hat oder wenn eine Version hängen bleibt')
    expect(within(updates).getByRole('link', { name: 'Neue Versionen' })).toHaveAttribute('href', '#office-updates')
    expect(leadsTo('Verbundene Rechner des Büros')).toBe('/app/organization/cad#office-computers')
  })

  it('tells the IT exactly how to hold them back or switch them off, on Windows and on the Mac', () => {
    card(WINDOWS, MACOS)
    expect(text()).toMatch(/„automatic“ \(Voreinstellung\), „notify“ .* „off“ .*„UpdateDelayDays“ \(0 bis 365\)/)
    expect(text()).toMatch(/reg add "HKLM\\SOFTWARE\\Policies\\[^\\]+\\WorkspacePanel" \/v Updates \/t REG_SZ \/d off \/f/)
    expect(text()).toMatch(/in Archicad\\policy/)
    expect(text()).toContain(`für ${MAC_POLICY_DOMAIN}.`)
    expect(text()).toContain('darin steht „automatic“; zum Abschalten auf „off“ oder „notify“ ändern')
  })

  it('leads from every mention of the text for the IT to it, unfolded, also when the card is still closed', async () => {
    card(WINDOWS)
    const usage = within(screen.getByTestId('cad-rollout-where')).getByRole('link', { name: 'Text für die IT' })
    expect(usage).toHaveAttribute('href', '#office-it-text')
    cleanup()
    window.location.hash = '#office-it-text'
    try {
      folded(WINDOWS)
      expect((await screen.findByTestId('cad-rollout-text')).textContent).toMatch(/HKLM/)
    } finally {
      window.location.hash = ''
    }
  })

  it('tells the IT what a computer reports and how to keep it to failures or to nothing, in the same template', () => {
    card(WINDOWS, MACOS)
    expect(text()).toMatch(/Einstellung „Telemetry“: „on“ \(Voreinstellung: wie es genutzt wird und was schiefging\), „errors“ \(nur was schiefging\) oder „off“ \(nichts außer dem, was die Verbindung braucht\)\. Sie steht in derselben Vorlage und demselben Profil wie „Updates“\. Hat das Büro in .+ weniger gewählt, gilt das\./)
    expect(text()).toContain('nur, wenn Sie unten „notify“ oder „off“ einstellen')
    expect(text()).toContain(`/Library/Application Support/WorkspacePanel/policy/${MAC_POLICY_DOMAIN}.mobileconfig`)
  })
})

describe('when a model is copied', () => {
  const rule = copyRule(createTranslator(cadCopy.messages.de))

  it('is said by the one rule, word for word, in the text for the IT and in the table of what is copied, and once in short beside it', async () => {
    const office: OfficeCadClient = {
      computers: () => Promise.resolve({ computers: [], notConnected: [] }),
      endComputer: () => Promise.resolve(),
      models: () => Promise.resolve({ models: [], hidden: 0 }),
      pause: () => Promise.resolve(),
      deleteCopies: () => Promise.resolve(),
    }
    render(
      <I18nProvider initialLocale="de">
        <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
          <OfficeCopyingProvider {...copying}>
            <OfficeRolloutCard installers={[WINDOWS]} facts={{ storedIn: 'Wien', keeping, models, gateway }} />
            <OfficeCopiesCard storedIn="Wien" client={office} />
          </OfficeCopyingProvider>
        </AppConfigProvider>
      </I18nProvider>
    )
    unfoldAll()
    expect(rule).toContain('„Ins Projekt kopieren“ gewählt hat')
    const where = within(screen.getByTestId('cad-rollout-where')).getAllByRole('listitem')[1]
    expect(where).not.toHaveTextContent(rule)
    expect(within(where).getByRole('link', { name: 'Was aus Archicad ins Projekt kopiert wird' })).toHaveAttribute('href', '/app/organization/cad#office-copies')
    expect(text()).toContain(`Danach: ${rule}`)
    expect(screen.getByText('Wann').parentElement).toHaveTextContent(rule)
    expect(document.body.textContent).not.toMatch(/von selbst in 3D hierher kopiert|kopiert .* es von selbst dorthin/)
  })
})

describe('the text an IT reads', () => {
  it('asks to stop Tapir looking for new versions in every account of a computer, not only in the one that installed', () => {
    card(WINDOWS, MACOS)
    expect(text()).toContain('Für jedes andere Konto bei dessen Anmeldung ausführen, etwa als Anmeldeskript:\n\n  powershell -NoProfile -ExecutionPolicy Bypass -File "%ProgramFiles%\\')
    expect(text()).toContain('in Archicad\\set_tapir_online_checks.ps1"')
    expect(text()).toContain('  osascript -l JavaScript "/Library/Application Support/WorkspacePanel/set_tapir_online_checks.js"')
  })

  it('keeps every address, command and checksum together, wrapping only what is wider than the text', () => {
    card({ ...WINDOWS, address: 'https://files.example.test/unsigned/ARCHOS-in-Archicad-0.1.0.exe' }, MACOS)
    text()
    const written = screen.getByTestId('cad-rollout-text')
    const whole = [...written.querySelectorAll('[data-unbroken]')].map((part) => part.textContent)
    expect(whole).toEqual(expect.arrayContaining(['https://files.example.test/unsigned/ARCHOS-in-Archicad-0.1.0.exe', `${window.location.origin}/app/organization/cad#office-computers`, '0a'.repeat(32), 'certutil -hashfile setup.exe SHA256']))
    for (const address of (written.textContent ?? '').match(/https?:\/\/[^\s,]+[^\s,.]/g) ?? []) expect(whole.some((part) => part?.includes(address))).toBe(true)
    expect(written.className).not.toMatch(/overflow-wrap:anywhere|break-all/)
    for (const part of written.querySelectorAll('[data-unbroken]')) expect(part.className).toContain('whitespace-pre-wrap')
  })
})
