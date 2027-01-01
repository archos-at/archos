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
import { BRIDGE_PATIENCE_MS, CadDoorway } from './doorway'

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

const onProject = vi.fn()
const page = (name: SceneName, client?: CadClient) => {
  const scene = sceneNamed(name)
  return draw(scene, <CadDoorway onProject={onProject} office={scene.office} relink={scene.relink} install={scene.install} />, client)
}
const state = (name: string) => waitFor(() => expect(screen.getByTestId('cad-setup').dataset.state).toBe(name))
const download = () => screen.findByRole('link', { name: /^Für (Windows|Mac) laden$/ })

beforeEach(() => {
  at('Win32')
  onProject.mockClear()
  useOfferStore.setState({ ended: false })
})
afterEach(() => {
  cleanup()
  delete window.CadHost
  vi.useRealTimers()
})

describe('the page that leads into the CAD program', () => {
  it.each([
    ['Win32', '/api/cad/installer/windows', 'Zuerst „Weitere Informationen“, dann „Trotzdem ausführen“'],
    ['MacIntel', '/api/cad/installer/macos', 'Zuerst „Fertig“, dann „Dennoch öffnen“'],
  ])('hands out the file for %s and shows what the system will ask', async (platform, address, warning) => {
    at(platform)
    page('browser-new')
    expect((await download()).getAttribute('href')).toBe(address)
    expect(within(screen.getByTestId('cad-installer-warning')).getByRole('img', { name: warning })).toBeTruthy()
  })

  it('says before the installation that a model is copied only once the person agrees in Archicad, and where questions go', async () => {
    page('browser-new')
    await download()
    expect(screen.getByTestId('cad-setup-copies').textContent).toContain('Ihre Archicad-Datei bleibt, wo sie ist. In ein Projekt kopiert wird erst, wenn Sie in Archicad zustimmen.')
    expect(screen.getByTestId('cad-setup-providers').textContent).toContain('auch außerhalb der EU')
    cleanup()
    const { connection } = SCENES['browser-new']
    draw({ connection: { ...connection, sharesModels: false } }, <CadDoorway onProject={onProject} />)
    await download()
    expect(screen.queryByTestId('cad-setup-copies')).toBeNull()
  })

  it('goes from waiting to connected by itself, and leaves going on to the person', async () => {
    let connected = false
    const now = () => sceneNamed(connected ? 'browser-linked' : 'browser-new').connection
    page('browser-new', { ...fakeCadClient(SCENES['browser-new']), live: true, connection: () => Promise.resolve(now() as Exclude<CadScene['connection'], string>) })
    await state('file')
    connected = true
    act(() => void window.dispatchEvent(new Event('online')))
    await state('linked')
    expect(screen.getByRole('status').textContent).toContain('Archicad ist verbunden')
    expect(onProject).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Weiter zum Projekt' }))
    expect(onProject).toHaveBeenCalledWith(PROJECT_ID)
  })

  it('waits for the bridge when the program opened it, instead of offering the file inside the program', async () => {
    vi.useFakeTimers()
    draw(SCENES['browser-new'], <CadDoorway onProject={onProject} fromProgram />)
    await act(() => vi.advanceTimersByTimeAsync(1_000))
    expect(screen.getByTestId('cad-station').dataset.state).toBe('loading')
    await act(() => vi.advanceTimersByTimeAsync(BRIDGE_PATIENCE_MS * 20))
    expect(screen.getByTestId('cad-station').dataset.state).toBe('slow')
    expect(screen.queryByTestId('cad-setup-page')).toBeNull()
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

  it('is gone everywhere after one no, and the server keeps it', async () => {
    offer()
    const [dismiss] = await screen.findAllByRole('button', { name: 'Nicht mehr anzeigen' })
    const sent = vi.fn((..._: Parameters<typeof fetch>) => Promise.resolve(Response.json({ prefs: {} })))
    window.fetch = sent as unknown as typeof fetch
    fireEvent.click(dismiss)
    expect(shown()).toHaveLength(0)
    expect(sent.mock.calls[0][0]).toBe('/api/user/preferences')
    expect(JSON.parse(String(sent.mock.calls[0][1]?.body))).toEqual({ prefs: { cadOfferEndedAt: expect.any(String) } })
  })

  it.each([
    ['nobody is to be asked', () => offer(false)],
    ['the page is inside the program', () => offer(true, SCENES.linked)],
  ])('is not there when %s', async (_, show) => {
    show()
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)))
    expect(shown()).toHaveLength(0)
  })
})

describe('the connection in the profile', () => {
  const card = (devices: ReturnType<typeof device>[]) =>
    draw({ connection: { sharesModels: true, officeReports: 'on', installers: [], devices, models: [] } }, <CadConnectionCard />)

  it.each([
    ['windows', `Kam Tapir mit ${PRODUCT_NAME}, geht es mit, und Ihre Anmeldung auf diesem Rechner wird gelöscht.`],
    ['macos', 'Sind Sie dabei am Mac angemeldet, wird auch Ihre Anmeldung gelöscht.'],
  ] as const)('says that removing it from %s also deletes the sign-in left on that computer', async (platform, removal) => {
    card([device({ platform })])
    expect((await screen.findByTestId('cad-about')).textContent).toContain(removal)
  })

  it('names every part it installed, the program in the background and the one for new versions too', async () => {
    card([device()])
    const about = await screen.findByTestId('cad-about')
    expect(about).toHaveTextContent('ein Verbindungsprogramm, das im Hintergrund läuft, solange Archicad offen ist')
    expect(about).toHaveTextContent('ein Programm für neue Versionen, das beim Start des Rechners und stündlich nachsieht')
  })

  it('waits in the shape of what most people get: one button, and no list of computers', async () => {
    draw({ connection: 'loading' }, <CadConnectionCard />)
    const waiting = await screen.findByTestId('cad-connection')
    expect(within(waiting).queryByRole('heading', { name: 'Ihre verbundenen Rechner' })).toBeNull()
    expect(waiting.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(1)
    expect(waiting.querySelector('[data-slot="skeleton"]')?.className).toContain('h-9')
  })

  it('opens what was read in its own height, so the page below is not pushed down in one step', async () => {
    const opened: Element[] = []
    HTMLElement.prototype.animate = function () {
      opened.push(this)
      return { cancel: () => {}, playState: 'finished' } as unknown as Animation
    }
    card([device()])
    const about = await screen.findByTestId('cad-about')
    const computers = screen.getByRole('heading', { name: 'Ihre verbundenen Rechner' })
    delete (HTMLElement.prototype as { animate?: unknown }).animate
    expect(opened.some((frame) => frame.contains(about))).toBe(true)
    expect(opened.some((frame) => frame.contains(computers))).toBe(true)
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
