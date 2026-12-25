import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, PROJECT_ID, SCENES, sceneNamed, type CadScene, type SceneName } from '@/app/dev/_fixtures/cad'
import { useSceneHost } from '@/app/dev/_fixtures/cad-host'
import { device } from '@/app/dev/_fixtures/cad-model'
import { PRODUCT_NAME } from '@/lib/brand'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { CadOfferProvider, useOfferStore } from '../hooks/cad-offer'
import { CadClientProvider } from '../hooks/client-context'
import type { CadClient } from '../lib/client'
import { CadOffer } from './cad-offer'
import { CadConnectionCard } from './connection-card'
import { BRIDGE_PATIENCE_MS, CadDoorway, CadSwitchedOff } from './doorway'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/app/cad' }))
vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  useAuth: () => ({ switchToOrganization: vi.fn(), user: null, loading: false }),
  useAccessToken: () => ({}),
}))

const at = (platform: string, touchPoints = 0): void => {
  Object.defineProperty(window.navigator, 'platform', { value: platform, configurable: true })
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: touchPoints, configurable: true })
}

function Placed({ scene, children }: { scene: CadScene; children: ReactNode }) {
  return useSceneHost(scene) ? <>{children}</> : null
}

const draw = (scene: CadScene, children: ReactNode, client: CadClient = fakeCadClient(scene)) =>
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
        <CadClientProvider value={client}>
          <Placed scene={scene}>{children}</Placed>
        </CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )

const ROLLOUT = 'Für das ganze Büro einrichten'
const onProject = vi.fn()
const page = (name: SceneName, client?: CadClient) => {
  const scene = sceneNamed(name)
  return draw(
    scene,
    scene.switchedOff ? (
      <CadSwitchedOff />
    ) : (
      <CadDoorway onProject={onProject} office={scene.office} relink={scene.relink} install={scene.install} />
    ),
    client
  )
}
const state = (name: string) => waitFor(() => expect(screen.getByTestId('cad-setup').dataset.state).toBe(name))
const download = () => screen.findByRole('link', { name: /^Für (Windows|Mac) laden$/ })
const noDownload = () => expect(screen.queryByRole('link', { name: /^Für (Windows|Mac) laden$/ })).toBeNull()

beforeEach(() => {
  at('Win32')
  onProject.mockClear()
  useOfferStore.setState({ ended: false })
})
afterEach(() => {
  cleanup()
  delete window.CadHost
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the page that leads into the CAD program', () => {
  it.each([
    ['Win32', '/api/cad/installer/windows', 'Zuerst „Weitere Informationen“, dann „Trotzdem ausführen“'],
    ['MacIntel', '/api/cad/installer/macos', 'Zuerst „Fertig“, dann „Dennoch öffnen“'],
  ])('shows the picture, the file for %s, three steps and what the system will ask', async (platform, address, warning) => {
    at(platform)
    page('browser-new')
    expect((await download()).getAttribute('href')).toBe(address)
    expect(screen.getByTestId('cad-setup-picture')).toBeTruthy()
    expect(within(screen.getByTestId('cad-installer')).getAllByRole('listitem')).toHaveLength(3)
    expect(within(screen.getByTestId('cad-installer-warning')).getByRole('img', { name: warning })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Lassen Sie diese Seite offen. Sobald Archicad verbunden ist, geht es hier weiter.')
    expect(screen.queryByText(/6 Wände ändern/)).toBeNull()
  })

  it('says before the installation that a linked model is copied into its project, where the office does that', async () => {
    page('browser-new')
    await download()
    expect(screen.getByTestId('cad-setup-copies')).toBeTruthy()
    cleanup()
    const { connection } = SCENES['browser-new']
    draw({ connection: { ...connection, sharesModels: false } }, <CadDoorway onProject={onProject} />)
    await download()
    expect(screen.queryByTestId('cad-setup-copies')).toBeNull()
  })

  it('says what happens while Archicad is open, and who helps with the rights', async () => {
    page('browser-admin')
    await download()
    expect(screen.getByText('Ist Archicad noch offen, wartet die Installation, bis Sie es schließen.')).toBeTruthy()
    fireEvent.click(await download())
    expect(screen.getByText(/Verlangt es ein Kennwort, das Sie nicht haben, hilft Ihre IT/)).toBeTruthy()
  })

  it('tells the first step in the order in which it happens: the blue window, “Installieren”, then the question of the system', async () => {
    page('browser-new')
    fireEvent.click(await download())
    const [first] = within(screen.getByTestId('cad-installer')).getAllByRole('listitem')
    expect(first.textContent).toMatch(/Jetzt diese Datei öffnen.*blaues Fenster.*Trotzdem ausführen.*Danach „Installieren“ wählen.*Änderungen vornehmen darf: „Ja“/)
  })

  it.each(['browser-new', 'browser-admin'] satisfies SceneName[])('says when versions come and where a model is switched off, and who is asked: %s', async (name) => {
    page(name)
    await download()
    const copies = screen.getByTestId('cad-setup-copies')
    expect(copies.textContent).toContain('Ihre Archicad-Datei bleibt, wo sie ist. In ein Projekt kopiert wird erst, wenn Sie in Archicad zustimmen.')
    expect(within(copies).queryByText(/Vorher wird nichts kopiert/)).toBeNull()
    fireEvent.click(within(copies).getByRole('button', { name: 'Was kopiert wird und wo Sie es ausschalten' }))
    const card = 'Archicad auf Ihren Rechnern'
    expect(copies.textContent).toMatch(/beim Öffnen, beim Sichern und zwei Minuten nach der letzten Änderung\. Alle mit Zugang zum Projekt können sie öffnen\..*in Ihrem Profil unter /)
    expect(copies.textContent).toContain(`in Ihrem Profil unter ${card}.`)
    expect(copies.textContent?.split('Ihre Archicad-Datei bleibt, wo sie ist.')).toHaveLength(2)
    expect(copies.textContent).toContain('bei der kopierten Datei, wenn Sie diese öffnen, und solange das Modell bei Ihnen in Archicad offen ist, auch in Ihrem Profil')
    expect(copies.textContent).toContain('für dieses Modell mit dem Schalter „Ins Projekt kopieren“ ausschalten, wenn Sie im Projekt Dateien bearbeiten dürfen')
    expect(within(copies).getByRole('link', { name: 'Was aus Archicad ins Projekt kopiert wird' })).toHaveAttribute('href', '/app/organization/cad#office-copies')
    expect(within(copies).getByRole('link', { name: card }).getAttribute('href')).toBe('/app/profile#cad-connection')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(`${PRODUCT_NAME} in Archicad`)
    const providers = screen.getByTestId('cad-setup-providers')
    expect(providers.textContent).toContain('auch außerhalb der EU')
    expect(within(providers).getByRole('link', { name: 'Alle Dienstleister' }).getAttribute('href')).toBe('/legal/subprocessors')
  })

  it('answers the press: where the file is, what it looks like, and that the first step is now', async () => {
    page('browser-new')
    const link = await download()
    expect(screen.queryByTestId('cad-file-taken')).toBeNull()
    fireEvent.click(link)
    expect(screen.getByText('Die Datei kommt in Ihre Downloads.')).toBeTruthy()
    expect(screen.getByTestId('cad-file-taken').textContent).toBe('workspace-panel-setup-1.0.0.exe')
    const [first] = within(screen.getByTestId('cad-installer')).getAllByRole('listitem')
    expect(first.getAttribute('aria-current')).toBe('step')
    expect(first.textContent).toContain('Jetzt diese Datei öffnen')
    noDownload()
    expect(screen.getByRole('link', { name: /Noch einmal laden/ }).getAttribute('href')).toBe('/api/cad/installer/windows')
    expect(screen.getByText(/geht es hier weiter/)).toBeTruthy()
  })

  it('remembers that the file was taken when the page looks for the connection again', async () => {
    const { connection } = SCENES['browser-new']
    const look = vi.fn(() => Promise.resolve(structuredClone(connection)))
    page('browser-new', { ...fakeCadClient(SCENES['browser-new']), live: true, connection: look })
    fireEvent.click(await download())
    const looked = look.mock.calls.length
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    expect(look.mock.calls.length).toBeGreaterThan(looked)
    expect(screen.getByTestId('cad-file-taken')).toBeTruthy()
    noDownload()
  })

  it('lets a person choose where the browser does not say which computer it is', async () => {
    at('Linux x86_64')
    page('browser-new')
    expect(await screen.findByText('Auf welchem Rechner läuft Ihr Archicad?')).toBeTruthy()
    expect(within(screen.getByTestId('cad-installer')).getAllByRole('listitem')).toHaveLength(3)
    fireEvent.click(screen.getByRole('link', { name: 'Für Mac laden' }))
    expect(screen.getByTestId('cad-file-taken').textContent).toMatch(/\.pkg$/)
    expect(screen.getByText(/Dennoch öffnen/)).toBeTruthy()
  })

  it('says when a code is needed and what to do with it, before it makes one', async () => {
    page('browser-new')
    fireEvent.click(await screen.findByRole('button', { name: 'Archicad fragt nach einem Code' }))
    expect(await screen.findByText(/^Nur nötig, wenn .* dort einfügen\.$/)).toBeTruthy()
  })

  it('keeps quiet about a warning a signed file does not raise', async () => {
    const signed = SCENES['browser-new'].connection
    draw(
      { connection: { ...signed, installers: signed.installers.map((one) => ({ ...one, signed: true })) } },
      <CadDoorway onProject={onProject} />
    )
    await download()
    expect(screen.queryByTestId('cad-installer-warning')).toBeNull()
  })

  it('goes from waiting to connected by itself, and leaves going on to the person', async () => {
    let connected = false
    const now = () => sceneNamed(connected ? 'browser-linked' : 'browser-new').connection
    const client = fakeCadClient(SCENES['browser-new'])
    page('browser-new', { ...client, live: true, connection: () => Promise.resolve(now() as Exclude<CadScene['connection'], string>) })
    await state('file')
    connected = true
    act(() => void window.dispatchEvent(new Event('online')))
    await state('linked')
    expect(screen.getByRole('status').textContent).toContain('Archicad ist verbunden')
    noDownload()
    expect(screen.getByTestId('cad-setup-copies').textContent).toContain('In ein Projekt kopiert wird erst, wenn Sie in Archicad zustimmen.')
    expect(screen.getByTestId('cad-setup-providers').textContent).toMatch(/^Ihre Fragen gehen mit den nötigen Angaben aus dem Modell an Anbieter künstlicher Intelligenz, auch außerhalb der EU\./)
    expect(screen.queryByText(/Ohne Projekt wird nichts kopiert/)).toBeNull()
    expect(onProject).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zum Projekt' }))
    expect(onProject).toHaveBeenCalledWith(PROJECT_ID)
  })

  it('puts the file in front for a connected person who came for it', async () => {
    page('browser-install')
    expect(await download()).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Weiter zum Projekt' })).toBeTruthy()
  })

  it('asks for the project of a model without one, and goes there', async () => {
    page('browser-unlinked')
    fireEvent.click(await screen.findByRole('button', { name: /Volksschule Hietzing/ }))
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('project-1'))
  })

  it('goes to the project of the model the person points at', async () => {
    page('browser-several')
    fireEvent.click(await screen.findByRole('button', { name: /Volksschule Hietzing/ }))
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('project-1'))
  })

  it.each([
    ['browser-no-model', 'no-model', 'Öffnen Sie in Archicad ein Projekt.'],
    ['away', 'away', /^Archicad ist eingerichtetStarten Sie Archicad auf/],
  ] satisfies [SceneName, string, string | RegExp][])('tells a person who is set up the one thing missing: %s', async (name, kind, words) => {
    page(name)
    await state(kind)
    expect(screen.getByRole('status').textContent).toMatch(words)
    noDownload()
    const named = screen.getAllByRole('link', { name: 'Archicad auf Ihren Rechnern' }).map((link) => link.getAttribute('href'))
    expect(new Set(named)).toEqual(new Set(['/app/profile#cad-connection']))
  })

  it('sends a person at a tablet to the right computer, with the address to take along', async () => {
    at('MacIntel', 5)
    page('browser-new')
    expect(await screen.findByText(/an dem Sie mit Archicad arbeiten/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /\/app\/cad/ })).toBeTruthy()
    noDownload()
  })

  it('lets a person at a phone send themselves the link, and does not ask them to wait there', async () => {
    at('iPhone', 5)
    page('browser-new')
    const send = await screen.findByRole('link', { name: 'Link an mich schicken' })
    expect(decodeURIComponent(send.getAttribute('href') ?? '')).toContain(`${window.location.origin}/app/cad`)
    expect(screen.queryByText(/geht es hier weiter/)).toBeNull()
    cleanup()
    const share = vi.fn(() => Promise.resolve())
    Object.defineProperty(window.navigator, 'share', { value: share, configurable: true })
    page('browser-new')
    fireEvent.click(await screen.findByRole('button', { name: 'Link an mich schicken' }))
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: `${window.location.origin}/app/cad` }))
    Reflect.deleteProperty(window.navigator, 'share')
  })

  it('says so where there is no file for this system, and still hands out the other', async () => {
    at('MacIntel')
    page('browser-windows-only')
    expect(await screen.findByText(/^Für den Mac gibt es .* noch nicht\.$/)).toBeTruthy()
    expect(screen.queryByText(/geht es hier weiter/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Windows' }).getAttribute('href')).toBe('/api/cad/installer/windows')
    fireEvent.click(screen.getByRole('link', { name: 'Windows' }))
    expect(screen.getByText(/Öffnen Sie sie auf dem anderen Rechner/)).toBeTruthy()
  })

  it('has no dead button where the operator gave no file, and keeps the code within reach', async () => {
    page('browser-no-file')
    expect(await screen.findByText(/noch keine Installationsdatei/)).toBeTruthy()
    noDownload()
    fireEvent.click(screen.getByRole('button', { name: 'Archicad fragt nach einem Code' }))
    expect(await screen.findByRole('button', { name: 'Code erstellen' })).toBeTruthy()
  })

  it('is a page with a way back where the office does not have the program', async () => {
    page('browser-switched-off')
    await state('switched-off')
    expect(screen.getAllByRole('link', { name: /^Zurück zu/ }).length).toBeGreaterThan(0)
    noDownload()
  })

  it('keeps its picture while it loads and when the line is down', async () => {
    page('browser-loading')
    expect(await screen.findByTestId('cad-setup-loading')).toBeTruthy()
    cleanup()
    page('browser-unreachable')
    await state('unreachable')
    expect(screen.getByTestId('cad-setup-picture')).toBeTruthy()
  })

  it('leads the person who manages the office to the instructions for its IT, and nobody else', async () => {
    page('browser-new')
    await download()
    expect(screen.queryByRole('link', { name: ROLLOUT })).toBeNull()
    cleanup()
    page('browser-admin')
    expect((await screen.findByRole('link', { name: ROLLOUT })).getAttribute('href')).toBe('/app/organization/cad#cad-rollout')
  })

  it('waits for the bridge when the program opened it, instead of offering the file inside the program', async () => {
    vi.useFakeTimers()
    draw(SCENES['browser-new'], <CadDoorway onProject={onProject} fromProgram />)
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.queryByTestId('cad-setup-page')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(BRIDGE_PATIENCE_MS))
    expect(screen.getByTestId('cad-setup-page')).toBeTruthy()
  })
})

describe('the offer to set the program up', () => {
  const offer = (offered = true, scene: CadScene = SCENES['browser-new']) =>
    draw(
      scene,
      <CadOfferProvider offered={offered}>
        <CadOffer place="files" />
        <CadOffer place="viewer" />
      </CadOfferProvider>
    )
  const shown = () => screen.queryAllByTestId('cad-offer')
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))

  it('leads to the page', async () => {
    offer()
    const links = await screen.findAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/app/cad', '/app/cad'])
  })

  it('is gone everywhere after one no, says there where to find it later, and the server keeps it', async () => {
    offer()
    const [dismiss] = await screen.findAllByRole('button', { name: 'Nicht mehr anzeigen' })
    const sent = vi.fn((..._: Parameters<typeof fetch>) => Promise.resolve(Response.json({ prefs: {} })))
    window.fetch = sent as unknown as typeof fetch
    fireEvent.click(dismiss)
    expect(shown()).toHaveLength(0)
    expect(screen.getByTestId('cad-offer-later').textContent).toMatch(/im Menü bei Ihrem Namen/)
    expect(sent.mock.calls[0][0]).toBe('/api/user/preferences')
    expect(JSON.parse(String(sent.mock.calls[0][1]?.body))).toEqual({ prefs: { cadOfferEndedAt: expect.any(String) } })
  })

  it('is gone once a computer is connected', async () => {
    draw(
      SCENES['browser-linked'],
      <CadOfferProvider offered>
        <CadOffer place="chat" />
        <CadConnectionCard />
      </CadOfferProvider>
    )
    await screen.findByText('Jetzt verbunden')
    await waitFor(() => expect(shown()).toHaveLength(0))
  })

  it.each([
    ['nobody is to be asked', () => offer(false)],
    ['the page is inside the program', () => offer(true, SCENES.linked)],
    ['the person holds a phone', () => (at('iPhone', 5), offer())],
  ])('is not there when %s', async (_, show) => {
    show()
    await settle()
    expect(shown()).toHaveLength(0)
  })
})

describe('the connection in the profile', () => {
  const card = (devices: ReturnType<typeof device>[]) =>
    draw({ connection: { sharesModels: true, officeReports: 'on', installers: [], devices, models: [] } }, <CadConnectionCard />)

  it('leads a person without a computer to the page', async () => {
    card([])
    expect((await screen.findByRole('link', { name: 'Archicad einrichten' })).getAttribute('href')).toBe('/app/cad')
  })

  it('says of a computer that is not there now that it is not connected, in the words it uses for one that is', async () => {
    card([device({ live: false, lastSeenAt: '2026-12-24T10:00:00Z' })])
    expect(await screen.findByText('Gerade nicht verbunden')).toBeInTheDocument()
  })

  it('keeps the computers, and leads to the file for a further one', async () => {
    card([device()])
    expect(await screen.findByRole('button', { name: 'Verbindung beenden' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Weiteren Rechner verbinden' }).getAttribute('href')).toBe('/app/cad?install=1')
  })

  it.each([
    ['windows', `Kam Tapir mit ${PRODUCT_NAME}, geht es mit, und Ihre Anmeldung auf diesem Rechner wird gelöscht.`],
    ['macos', 'Sind Sie dabei am Mac angemeldet, wird auch Ihre Anmeldung gelöscht.'],
  ] as const)('says that removing it from %s also deletes the sign-in left on that computer', async (platform, removal) => {
    card([device({ platform })])
    expect((await screen.findByTestId('cad-about')).textContent).toContain(removal)
  })

  it('lands a way to the switches on their part of the page, with its heading in view', async () => {
    const scrolled = vi.fn()
    const scrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this)
    }
    window.location.hash = '#cad-copying'
    try {
      draw(SCENES['browser-linked'], <CadConnectionCard />)
      const heading = await screen.findByRole('heading', { name: 'Einstellungen zum Kopieren ins Projekt', level: 3 })
      const part = heading.closest('section')
      expect(part).toHaveAttribute('id', 'cad-copying')
      expect(part?.firstElementChild).toBe(heading)
      expect(scrolled).toHaveBeenCalledWith(part)
    } finally {
      window.location.hash = ''
      Element.prototype.scrollIntoView = scrollIntoView
    }
  })

  it('lands the way from the menus on what is installed and how it goes away again, with its heading in view', async () => {
    const scrolled = vi.fn()
    const scrollIntoView = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this)
    }
    window.location.hash = '#cad-installation'
    try {
      draw(SCENES['browser-linked'], <CadConnectionCard />)
      const heading = await screen.findByRole('heading', { name: `Über ${PRODUCT_NAME} in Archicad`, level: 3 })
      const part = heading.closest('section')
      expect(part).toHaveAttribute('id', 'cad-installation')
      expect(part?.firstElementChild).toBe(heading)
      expect(scrolled).toHaveBeenCalledWith(part)
    } finally {
      window.location.hash = ''
      Element.prototype.scrollIntoView = scrollIntoView
    }
  })

  it('says which version the reader’s computers run and how a new one comes, where the menu in the program leads', async () => {
    draw(SCENES['browser-linked'], <CadConnectionCard />)
    const about = await screen.findByTestId('cad-about')
    expect(about).toHaveTextContent('Version1.0.0')
    expect(about).not.toHaveTextContent('Dell Precision 3660')
    expect(about).toHaveTextContent('Sie kommen von selbst, sobald Sie an dem Rechner angemeldet sind. Ab wann, entscheidet Ihr Büro unter „Neue Versionen“: sofort, einige Tage später oder erst, wenn es eine Version freigibt, etwa nach einer Abgabe.')
    expect(within(about).getByRole('link', { name: 'Neue Versionen' })).toHaveAttribute('href', '/app/organization/cad#office-updates')
  })

  it('names the computers beside their versions only where they run different ones', async () => {
    card([device({ id: 'a', model: 'Dell Precision 3660', version: '1.0.0' }), device({ id: 'b', model: 'Lenovo ThinkStation P3', version: '1.1.0' })])
    expect(await screen.findByTestId('cad-about')).toHaveTextContent('1.0.0 auf „Dell Precision 3660“, 1.1.0 auf „Lenovo ThinkStation P3“')
  })

  it('names every part it installed, the program in the background and the one for new versions too', async () => {
    card([device()])
    const about = await screen.findByTestId('cad-about')
    expect(about).toHaveTextContent('ein Verbindungsprogramm, das im Hintergrund läuft, solange Archicad offen ist')
    expect(about).toHaveTextContent('ein Programm für neue Versionen, das beim Start des Rechners und stündlich nachsieht')
  })

  it('says inside the program how it goes away again, before any computer is connected', async () => {
    draw(SCENES['not-connected'], <CadConnectionCard />)
    expect((await screen.findByTestId('cad-about')).textContent).toContain(`den Eintrag „${PRODUCT_NAME} in Archicad“ deinstallieren`)
  })

  it('ends the connection of a computer on the second press, and shows it gone', async () => {
    const devices = [device()]
    const scene = { connection: { sharesModels: true, officeReports: 'on' as const, installers: [], devices, models: [] } }
    const connection = () => Promise.resolve({ ...scene.connection, devices: [...devices] })
    const removeDevice = vi.fn(async () => void devices.pop())
    draw(scene, <CadConnectionCard />, { ...fakeCadClient(scene), connection, removeDevice })
    fireEvent.click(await screen.findByRole('button', { name: 'Verbindung beenden' }))
    expect(removeDevice).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByTestId('cad-machine-disconnect-confirm'))
    await waitFor(() => expect(removeDevice).toHaveBeenCalledExactlyOnceWith(device().id))
    expect(await screen.findByRole('link', { name: 'Archicad einrichten' })).toBeTruthy()
  })
})
