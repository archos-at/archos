// @disk-inputs: ../../contracts/cad-addon-pipe.json
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { CadClientProvider } from '../hooks/client-context'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { SIGN_IN_REASONS } from '../lib/host'
import { CadDoorway } from './doorway'
import { HostPairing } from './pairing'
import { StationAction } from './station-action'

type Said = { state: string; reason?: string | null }

const client: CadClient = {
  ...HTTP_CAD_CLIENT,
  live: false,
  createCode: () => Promise.resolve({ code: 'fresh', expiresAt: '2030-01-01T00:00:00Z' }),
  connection: () => Promise.resolve({ sharesModels: true, officeReports: 'on', installers: [], devices: [], models: [] }),
}

function draw(shown: ReactNode) {
  return render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
        <CadClientProvider value={client}>{shown}</CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
}

/** Archicad as the page sees it: each accepted code plays the given states, and the last one stays. */
function archicad(answers: { accepts?: boolean[]; then: Said[] }) {
  let now: Said = { state: 'not-connected' }
  const accepts = [...(answers.accepts ?? [])]
  const connect = vi.fn(async () => {
    if (accepts.shift() === false) return false
    const [first, ...rest] = answers.then
    now = first
    rest.forEach((said, index) => setTimeout(() => (now = said), (index + 1) * 1_800))
    return true
  })
  window.CadHost = {
    getStatus: () => Promise.resolve(JSON.stringify({ type: 'status', ...now })),
    connect,
    openInBrowser: () => Promise.resolve(null),
  }
  return connect
}

const connectButton = () => screen.findByRole('button', { name: /Archicad verbinden/ })

describe('connecting from inside the program', () => {
  afterEach(() => {
    delete window.CadHost
    window.localStorage.clear()
  })

  it('knows every reason the contract with the add-on gives', () => {
    const contract = JSON.parse(readFileSync(new URL('../../../../../../contracts/cad-addon-pipe.json', import.meta.url), 'utf8'))
    expect(contract.reasons.signIn.values).toEqual([...SIGN_IN_REASONS])
  })

  it('says why a sign-in came to nothing after the page showed another state meanwhile, and offers the code', async () => {
    window.localStorage.setItem('cad-connection-asked', '1')
    archicad({ then: [{ state: 'connecting' }, { state: 'not-connected', reason: 'sign_in_unreachable' }] })
    draw(<CadDoorway onProject={vi.fn()} />)
    fireEvent.click(await connectButton())
    await waitFor(() => expect(screen.queryByTestId('cad-pairing')).toBeNull(), { timeout: 4_000 })
    expect((await screen.findByRole('alert', {}, { timeout: 6_000 })).textContent).toContain('konnte')
    expect(screen.getByLabelText('Code einfügen')).toBeTruthy()
  })

  it.each([
    ['code_refused', 'Code'],
    ['sign_in_unreachable', 'Firewall'],
    ['no_key_store', 'Schlüsselbund'],
  ])('says why connecting Archicad to this office came to nothing: %s', async (reason, said) => {
    archicad({ then: [{ state: 'connecting' }, { state: 'not-connected', reason }] })
    draw(<StationAction station={{ kind: 'other-office', name: null }} office={{ name: 'Berger Architekten', organizations: [], canCreateProjects: true, managesOffice: false }} />)
    fireEvent.click(await screen.findByRole('button', { name: /verbinden/ }))
    const alert = await screen.findByRole('alert', {}, { timeout: 4_000 })
    expect(alert.textContent).toContain(said)
    expect(alert.textContent).not.toMatch(/problems\.|connect\./)
  })

  it('asks again by itself when Archicad was not ready to ask', async () => {
    const connect = archicad({ accepts: [false], then: [{ state: 'asking' }] })
    draw(<HostPairing />)
    fireEvent.click(await connectButton())
    await waitFor(() => expect(connect).toHaveBeenCalledTimes(2), { timeout: 4_000 })
    expect(connect).toHaveBeenLastCalledWith('fresh')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so when Archicad never asks', async () => {
    archicad({ accepts: [false, false], then: [] })
    draw(<HostPairing />)
    fireEvent.click(await connectButton())
    expect((await screen.findByRole('alert', {}, { timeout: 4_000 })).textContent).toContain('kam nicht zustande')
  })

  it('is ready again right after the person said no, without calling it a fault', async () => {
    archicad({ then: [{ state: 'asking' }, { state: 'not-connected' }] })
    draw(<HostPairing />)
    fireEvent.click(await connectButton())
    await screen.findByRole('button', { name: /Bestätigen Sie/ })
    await waitFor(() => expect(screen.queryByRole('button', { name: /Bestätigen Sie/ })).toBeNull(), { timeout: 4_000 })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
