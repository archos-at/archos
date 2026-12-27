import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeCadClient, PROJECT_ID, SCENES, sceneNamed, sharedModel, type CadScene, type SceneName } from '@/app/dev/_fixtures/cad'
import { useSceneHost } from '@/app/dev/_fixtures/cad-host'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { namedOutsideModelContent } from '@/test-utils/model-content'
import { CadClientProvider } from '../hooks/client-context'
import { OpenModelProvider } from '../hooks/open-model'
import { LAST_PATIENCE_MS } from '../hooks/use-cad-station'
import type { CadClient } from '../lib/client'
import { CadDoorway } from './doorway'
import { OpenModelNotice } from './open-model-notice'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), back: vi.fn() }), usePathname: () => '/app/cad' }))
const switchToOrganization = vi.hoisted(() => vi.fn<(id: string) => Promise<void>>(async () => {}))
vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  useAuth: () => ({ switchToOrganization, user: null, loading: false }),
  useAccessToken: () => ({}),
}))

function Placed({ name, children }: { name: SceneName; children: ReactNode }) {
  return useSceneHost(sceneNamed(name)) ? <>{children}</> : null
}

const draw = (name: SceneName, children: ReactNode, client: CadClient = fakeCadClient(sceneNamed(name))) =>
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
        <CadClientProvider value={client}>
          <Placed name={name}>{children}</Placed>
        </CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )

const doorway = (name: SceneName) => {
  const scene = sceneNamed(name)
  return draw(name, <CadDoorway onProject={vi.fn()} office={scene.office} relink={scene.relink} />)
}
const beside = (name: SceneName, projectId: string | null, client?: CadClient) =>
  draw(
    name,
    <OpenModelProvider projectId={projectId} office={sceneNamed(name).office}>
      <OpenModelNotice />
    </OpenModelProvider>,
    client
  )
const settled = async (state: string): Promise<HTMLElement> => {
  await waitFor(() => expect(screen.getByTestId('cad-station').dataset.state).toBe(state))
  return screen.getByTestId('cad-station')
}
const looked = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)))

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  vi.useRealTimers()
})

describe('the window beside the program', () => {
  it.each([
    ['signed-out', 'signed-out', 'Anmelden'],
    ['unreachable', 'unreachable', null],
    ['connector-outdated', 'outdated', 'Jetzt aktualisieren'],
    ['trouble', 'trouble', 'Ohne Modell weiter'],
  ] satisfies [SceneName, string, string | null][])('%s: a short sentence, at most one press, and no error code', async (name, state, press) => {
    doorway(name)
    const shown = await settled(state)
    const presses = [...within(shown).queryAllByRole('button'), ...within(shown).queryAllByRole('link')]
    await waitFor(() => expect(presses.map((one) => one.textContent)).toEqual(press === null ? [] : [expect.stringContaining(press)]))
    const said = (shown.textContent ?? '').replace(presses[0]?.textContent ?? '', '')
    expect(said.length).toBeLessThan(80)
    expect(said).not.toMatch(/fehler|problem|ungültig|\d{3}/i)
  })

  it('leads out of the wrong office both ways: to the office Archicad has, or Archicad to this one', async () => {
    doorway('other-office')
    const shown = await settled('other-office')
    expect(within(shown).getAllByRole('button').map((one) => one.textContent)).toEqual([
      expect.stringContaining('Zu „Atelier Nord“ wechseln'),
      expect.stringContaining('Archicad mit „Berger Architekten“ verbinden'),
    ])
  })

  it('offers the other offices of a person whose project is not in this one, and says when switching failed', async () => {
    switchToOrganization.mockRejectedValueOnce(new Error('offline'))
    doorway('no-projects')
    fireEvent.click(await screen.findByRole('button', { name: 'Das Projekt liegt in einem anderen Büro' }))
    expect(screen.queryByRole('button', { name: /Zu „Berger Architekten“/ })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Zu „Atelier Nord“ wechseln' }))
    expect(switchToOrganization).toHaveBeenCalledWith('org-2')
    expect((await screen.findByRole('alert')).textContent).toContain('Der Wechsel hat nicht geklappt')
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
    expect(screen.queryByRole('textbox')).toBeNull()
    window.CadHost!.connect = () => Promise.reject(new Error('refused'))
    fireEvent.click(screen.getByRole('button', { name: 'Archicad verbinden' }))
    expect(await screen.findByRole('textbox')).toBeTruthy()
  })
})

describe('above the message field', () => {
  it('says once, at the open model, that it goes into this project from here, and is gone once read', async () => {
    beside('linked', PROJECT_ID, fakeCadClient({ ...SCENES.linked, shared: [sharedModel()] }))
    await waitFor(() => expect(screen.getByTestId('open-model-notice').dataset.state).toBe('copied'))
    const shown = screen.getByTestId('open-model-notice')
    expect(within(shown).getByTestId('cad-copied-there')).toHaveTextContent(/kommt als 3D-Kopie ins Projekt „Wohnbau Lindengasse“, auch von diesem Rechner\./)
    fireEvent.click(within(shown).getByRole('button', { name: 'Verstanden' }))
    await waitFor(() => expect(screen.queryByTestId('open-model-notice')).toBeNull())
    cleanup()
    beside('linked', PROJECT_ID, fakeCadClient({ ...SCENES.linked, shared: [sharedModel()] }))
    await looked()
    expect(screen.queryByTestId('open-model-notice')).toBeNull()
  })

  it.each([PROJECT_ID, null])('offers to end what is painted over the model in this Archicad beside %s, whoever painted it', async (projectId) => {
    const client = fakeCadClient(SCENES.highlighted)
    const show = vi.spyOn(client, 'show')
    beside('highlighted', projectId, client)
    fireEvent.click(await screen.findByRole('button', { name: 'Hervorhebung beenden' }))
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(show.mock.calls[0][0]).toBe(PROJECT_ID)
    expect(show.mock.calls[0][1]).toMatchObject({ mode: 'clear', projectKey: 'a'.repeat(64) })
  })
})

describe('the name of a model, which product analytics never counts', () => {
  const namesIn = ({ connection, host, shared }: CadScene): string[] => [
    ...(typeof connection === 'object' ? connection.models.flatMap(({ projectName }) => (projectName ? [projectName] : [])) : []),
    ...(host?.openProject ? [host.openProject] : []),
    ...(shared ?? []).map(({ name }) => name),
  ]

  it.each(['several', 'unlinked', 'elsewhere'] satisfies SceneName[])('%s: lies only inside what is marked as model content, in the window and above the message field', async (name) => {
    const names = namesIn(sceneNamed(name))
    expect(names.length).toBeGreaterThan(0)
    doorway(name)
    await looked()
    expect(namedOutsideModelContent(names)).toEqual([])
    cleanup()
    beside(name, 'project-other', fakeCadClient({ ...sceneNamed(name), shared: [sharedModel()] }))
    await looked()
    expect(namedOutsideModelContent([...names, sharedModel().name])).toEqual([])
  })
})
