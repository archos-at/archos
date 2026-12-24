import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, PROJECT_ID, SCENES, sceneNamed, sharedModel, type CadScene, type SceneName } from '@/app/dev/_fixtures/cad'
import { useSceneHost } from '@/app/dev/_fixtures/cad-host'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { namedOutsideModelContent } from '@/test-utils/model-content'
import { CadClientProvider } from '../hooks/client-context'
import { OpenModelProvider } from '../hooks/open-model'
import { LAST_PATIENCE_MS } from '../hooks/use-cad-station'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { CadDoorway, CadSwitchedOff } from './doorway'
import { OpenModelNotice } from './open-model-notice'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/app/cad' }))
vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  useAuth: () => ({ switchToOrganization: vi.fn(), user: null, loading: false }),
  useAccessToken: () => ({}),
}))

function Placed({ name, children }: { name: SceneName; children: ReactNode }) {
  return useSceneHost(sceneNamed(name)) ? <>{children}</> : null
}

const draw = (name: SceneName, children: ReactNode, client: CadClient = fakeCadClient(sceneNamed(name))) =>
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de" fixedLocale>
        <CadClientProvider value={client}>
          <Placed name={name}>{children}</Placed>
        </CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )

const onProject = vi.fn()
const doorway = (name: SceneName, client?: CadClient) => {
  const scene = sceneNamed(name)
  return draw(
    name,
    scene.switchedOff ? (
      <CadSwitchedOff />
    ) : (
      <CadDoorway onProject={onProject} office={scene.office} relink={scene.relink} />
    ),
    client
  )
}

const settled = async (state: string): Promise<HTMLElement> => {
  await waitFor(() => expect(screen.getByTestId('cad-station').dataset.state).toBe(state))
  return screen.getByTestId('cad-station')
}

beforeEach(() => onProject.mockClear())
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  Reflect.deleteProperty(navigator, 'onLine')
  vi.useRealTimers()
})

describe('every state of the window beside the program', () => {
  const STATES: [SceneName, string, string | null][] = [
    ['loading', 'loading', null],
    ['connecting', 'connecting', null],
    ['asking', 'asking', null],
    ['signed-out', 'signed-out', 'Anmelden'],
    ['offline', 'offline', null],
    ['unreachable', 'unreachable', null],
    ['other-office', 'other-office', 'Zu „Atelier Nord“ wechseln'],
    ['other-account', 'other-office', 'Hier verbinden'],
    ['connector-missing', 'missing', 'Jetzt einrichten'],
    ['connector-stopped', 'stopped', 'Ohne Modell weiter'],
    ['connector-outdated', 'outdated', 'Jetzt aktualisieren'],
    ['no-key-store', 'locked', 'Ohne Modell weiter'],
    ['tapir-missing', 'missing', 'Jetzt einrichten'],
    ['tapir-old', 'outdated', 'Jetzt aktualisieren'],
    ['unsupported', 'unsupported', 'Ohne Modell weiter'],
    ['blocked', 'blocked', 'Ohne Modell weiter'],
    ['trouble', 'trouble', 'Ohne Modell weiter'],
    ['no-model', 'no-model', 'Ohne Modell weiter'],
    ['switched-off', 'switched-off', 'Ohne Modell weiter'],
  ]

  it.each(STATES)('%s: a picture, a short sentence, and at most one press', async (name, state, press) => {
    doorway(name)
    const shown = await settled(state)
    expect(within(shown).getByTestId('cad-station-picture')).toBeTruthy()
    const presses = [...within(shown).queryAllByRole('button'), ...within(shown).queryAllByRole('link')]
    await waitFor(() => expect(presses.map((one) => one.textContent)).toEqual(press === null ? [] : [expect.stringContaining(press)]))
    const said = (shown.textContent ?? '').replace(presses[0]?.textContent ?? '', '')
    expect(said.length).toBeLessThan(80)
    expect(said).not.toMatch(/fehler|problem|ungültig|\d{3}/i)
  })

  it('never waits for ever: after a while it offers to go on without the model', async () => {
    vi.useFakeTimers()
    doorway('connecting')
    await act(() => vi.advanceTimersByTimeAsync(500))
    await act(() => vi.advanceTimersByTimeAsync(LAST_PATIENCE_MS + 1_000))
    expect(screen.getByTestId('cad-station').dataset.state).toBe('slow')
    expect(screen.getByRole('link', { name: 'Ohne Modell weiter' })).toBeTruthy()
  })

  it('connects with one press, and asks for a code only after that failed', async () => {
    doorway('not-connected')
    await settled('not-connected')
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.queryByRole('textbox')).toBeNull()
    window.CadHost!.connect = () => Promise.reject(new Error('refused'))
    fireEvent.click(screen.getByRole('button', { name: 'Archicad verbinden' }))
    expect(await screen.findByRole('textbox')).toBeTruthy()
  })

  it('lets the person point at their model when several are open', async () => {
    vi.useFakeTimers()
    doorway('several')
    await act(() => vi.advanceTimersByTimeAsync(500))
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(screen.getByText('Welches Modell meinen Sie?')).toBeTruthy()
    vi.useRealTimers()
    fireEvent.click(screen.getByRole('button', { name: /Volksschule Hietzing/ }))
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('project-1'))
  })

  it('makes a project from the name of the model, and links it', async () => {
    const client = { ...fakeCadClient(SCENES.unlinked), createProject: HTTP_CAD_CLIENT.createProject }
    const link = vi.spyOn(client, 'link')
    doorway('unlinked', client)
    const make = await screen.findByRole('button', { name: 'Projekt „Lindengasse 12 Wohnbau“ anlegen' })
    const real = window.fetch
    const sent = vi.fn((...[input, init]: Parameters<typeof fetch>) =>
      init?.method === 'POST' ? Promise.resolve(Response.json({ id: 'made', name: 'x' })) : real(input, init)
    )
    window.fetch = sent as typeof fetch
    fireEvent.click(make)
    fireEvent.click(make)
    await waitFor(() => expect(link).toHaveBeenCalledWith('made', expect.any(String), undefined))
    const posts = sent.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ name: 'Lindengasse 12 Wohnbau', setup: 'self' }])
  })

  it('stays with the question when a linked model is to get another project', async () => {
    doorway('relink')
    expect(await screen.findByText(/^Zu welchem Projekt gehört „/)).toBeTruthy()
    expect(onProject).not.toHaveBeenCalled()
  })
})

describe('above the message field', () => {
  const beside = (name: SceneName, projectId: string | null = PROJECT_ID, client?: CadClient) =>
    draw(
      name,
      <OpenModelProvider projectId={projectId} office={sceneNamed(name).office}>
        <OpenModelNotice />
      </OpenModelProvider>,
      client
    )
  const notice = async (state: string) => {
    await waitFor(() => expect(screen.getByTestId('open-model-notice').dataset.state).toBe(state))
    return screen.getByTestId('open-model-notice')
  }

  it('is not there while the right model is open', async () => {
    const client = fakeCadClient(SCENES.linked)
    const asked = vi.spyOn(client, 'connection')
    beside('linked', PROJECT_ID, client)
    await waitFor(() => expect(asked).toHaveBeenCalled())
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)))
    expect(screen.queryByTestId('open-model-notice')).toBeNull()
    expect(screen.queryByTestId('highlight-in-program')).toBeNull()
  })

  it('says once, at the open model, that it goes into this project from here, and is gone once read', async () => {
    beside('linked', PROJECT_ID, fakeCadClient({ ...SCENES.linked, shared: [sharedModel()] }))
    const shown = await notice('copied')
    expect(within(shown).getByTestId('cad-copied-there')).toHaveTextContent(
      /^„Lindengasse 12, Einreichung“ kommt als 3D-Kopie ins Projekt „Wohnbau Lindengasse“, auch von diesem Rechner\. Eingeschaltet seit /
    )
    expect(within(shown).getByRole('switch')).toBeChecked()
    fireEvent.click(within(shown).getByRole('button', { name: 'Verstanden' }))
    await waitFor(() => expect(screen.queryByTestId('open-model-notice')).toBeNull())
    cleanup()
    beside('linked', PROJECT_ID, fakeCadClient({ ...SCENES.linked, shared: [sharedModel()] }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
    expect(screen.queryByTestId('open-model-notice')).toBeNull()
  })

  it.each([PROJECT_ID, 'project-other', null])('offers to end what is painted over the model in this Archicad beside %s, whoever painted it', async (projectId) => {
    const client = fakeCadClient(SCENES.highlighted)
    const show = vi.spyOn(client, 'show')
    beside('highlighted', projectId, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Hervorhebung beenden' }))
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(show.mock.calls[0][0]).toBe(PROJECT_ID)
    expect(show.mock.calls[0][1]).toMatchObject({ mode: 'clear', projectKey: 'a'.repeat(64) })
  })

  it('says that the program waits, without a press that would not help', async () => {
    beside('frozen')
    const shown = await notice('blocked')
    expect(within(shown).queryAllByRole('link')).toHaveLength(0)
  })

  it('leads to the project of the model that is open instead', async () => {
    beside('elsewhere')
    const shown = await notice('elsewhere')
    expect(within(shown).getByRole('link').getAttribute('href')).toBe('/app/projects/project-1/chat?new=1')
  })

  it('links a renamed model to this project with one press, and is gone', async () => {
    beside('unlinked')
    const shown = await notice('unlinked')
    fireEvent.click(within(shown).getByRole('button', { name: 'Mit diesem Projekt verknüpfen' }))
    await waitFor(() => expect(screen.queryByTestId('open-model-notice')).toBeNull(), { timeout: 4_000 })
  })

  it('leads back to the model from a chat without a project', async () => {
    beside('linked', null)
    expect(within(await notice('elsewhere')).getByRole('link')).toBeTruthy()
  })

  it.each(['no-model', 'connector-missing', 'not-connected', 'other-office', 'asking'] satisfies SceneName[])('has something to say about %s', async (name) => {
    beside(name)
    expect(await screen.findByTestId('open-model-notice')).toBeTruthy()
  })
})

describe('the name of a model, which product analytics never counts', () => {
  const namesIn = ({ connection, host, shared }: CadScene): string[] => [
    ...(typeof connection === 'object' ? connection.models.flatMap(({ projectName }) => (projectName ? [projectName] : [])) : []),
    ...(host?.openProject ? [host.openProject] : []),
    ...(shared ?? []).map(({ name }) => name),
  ]
  const NAMING = (Object.keys(SCENES) as SceneName[]).filter((name) => namesIn(sceneNamed(name)).length > 0)
  const looked = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)))

  it.each(NAMING)('%s: lies only inside what is marked as model content, in the window and above the message field', async (name) => {
    const names = namesIn(sceneNamed(name))
    doorway(name)
    await looked()
    expect(namedOutsideModelContent(names)).toEqual([])
    cleanup()
    draw(
      name,
      <OpenModelProvider projectId="project-other" office={sceneNamed(name).office}>
        <OpenModelNotice />
      </OpenModelProvider>,
      fakeCadClient({ ...sceneNamed(name), shared: [sharedModel()] })
    )
    await looked()
    expect(namedOutsideModelContent([...names, sharedModel().name])).toEqual([])
  })
})
