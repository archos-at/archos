import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useEffect, useRef, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import type { CadChangeRow, CadConnectionView, CadModelView } from '@/lib/cad/wire'
import { CadClientProvider } from '../hooks/client-context'
import { useShownStore } from '../hooks/shown-element'
import type { ChangeOnCard } from '../lib/change-decision'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { NO_OFFICE } from '../lib/office'
import { ChangeBody, ChangeDetails, type ChangeBodyProps } from './change-body'
import { CadDoorway } from './doorway'
import { ShownByAnswer } from './shown-by-answer'

const rows = (count: number): CadChangeRow[] =>
  Array.from({ length: count }, (_, index) => ({
    guid: `guid-${index + 1}`,
    type: 'Wall',
    elementId: `IW-${index + 1}`,
    story: 0,
    action: 'set',
    field: 'Feuerwiderstand',
    before: 'EI 60',
    after: 'EI 90',
  }))

const change = (over: Partial<ChangeOnCard> = {}): ChangeOnCard => ({
  id: 'c1',
  projectId: 'p1',
  cadProjectName: 'Lindengasse',
  title: 'Trennwände auf EI 90',
  status: 'previewed',
  changes: rows(3),
  outcome: null,
  createdAt: '2026-12-22T10:00:00Z',
  finishedAt: null,
  picture: null,
  rehearsed: true,
  unrehearsed: [],
  takeBack: 'whole',
  stays: [],
  outdatedZones: [],
  waiting: null,
  reason: null,
  cautions: [],
  leftOut: [],
  leftOutByPerson: [],
  revertible: false,
  revertOf: null,
  revertedBy: null,
  supersededBy: null,
  ...over,
})

const client = (over: Partial<CadClient> = {}): CadClient => ({
  ...HTTP_CAD_CLIENT,
  live: false,
  sharingOn: () => Promise.resolve(true),
  models: () => Promise.resolve([]),
  show: vi.fn(() => Promise.resolve({ shown: 1, notFound: 0 })),
  ...over,
})

const Opened = (props: ChangeBodyProps) => {
  const opened = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const details = opened.current?.querySelector('[data-attr="cad-change-details"]')
    if (details) fireEvent.click(details)
  }, [])
  return (
    <div ref={opened}>
      <ChangeBody {...props} />
      <ChangeDetails change={props.change} />
    </div>
  )
}

const draw = (children: ReactNode, own: CadClient = client()) =>
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
        <CadClientProvider value={own}>{children}</CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )

const rowOf = (name: string) => screen.getByTitle(`${name} in Archicad zeigen`)
const openRows = () => fireEvent.click(screen.getByRole('button', { name: /Werte einzeln/ }))

beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))

describe('a change', () => {
  it('says how many elements change, from what to what, before any row is opened', () => {
    const mixed = [...rows(2), { ...rows(3)[2], before: null }]
    draw(<Opened change={change({ changes: mixed })} />)
    const groups = screen.getByTestId('cad-change-groups')
    expect(groups.textContent).toContain('Feuerwiderstand3 Wände')
    expect(groups.textContent).toContain('EI 90')
    expect(within(groups).getAllByRole('listitem').map((line) => line.textContent)).toEqual(['1 ×bisherleer', '2 ×bisherEI 60'])
    expect(screen.queryByTestId('cad-change-table')).toBeNull()
  })

  it('marks the pressed row before Archicad has answered, and clears it on a second press', async () => {
    let answer: (value: { shown: number; notFound: number }) => void = () => undefined
    const show = vi.fn<CadClient['show']>(() => new Promise((resolve) => (answer = resolve)))
    draw(<Opened change={change()} />, client({ show }))
    openRows()
    fireEvent.click(rowOf('IW-2'))
    expect(rowOf('IW-2').getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(show.mock.calls[0][1]).toMatchObject({ mode: 'highlight', groups: [{ guids: ['guid-2'] }] })
    await act(async () => answer({ shown: 1, notFound: 0 }))
    fireEvent.click(rowOf('IW-2'))
    expect(rowOf('IW-2').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(show.mock.calls[1][1]).toMatchObject({ mode: 'clear' }))
  })

  it('leaves the drawing in the CAD program alone while the pointer rests on a row', async () => {
    const own = client()
    draw(<Opened change={change()} />, own)
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    openRows()
    fireEvent.pointerEnter(rowOf('IW-2').parentElement as HTMLElement, { pointerType: 'mouse' })
    await new Promise((resolve) => setTimeout(resolve, 150))
    fireEvent.pointerLeave(within(screen.getByTestId('cad-change-table')).getByRole('list'))
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(own.show).toHaveBeenCalledTimes(1)
  })

  it('keeps the reason when the highlight was refused, never the raw message', async () => {
    draw(<Opened change={change()} />, client({ show: () => Promise.reject(new ApiRequestError('raw text', 503, 'unavailable')) }))
    openRows()
    fireEvent.click(rowOf('IW-1'))
    expect(await screen.findByText(/Archicad ist beschäftigt/)).toBeTruthy()
    expect(screen.queryByText(/raw text/)).toBeNull()
  })

  it('folds a long change and draws only part of it when unfolded', () => {
    draw(<Opened change={change({ changes: rows(900) })} />)
    openRows()
    const table = within(screen.getByTestId('cad-change-table'))
    expect(table.getAllByRole('listitem').length).toBeLessThan(10)
    fireEvent.click(screen.getByRole('button', { name: 'Alle 900 Zeilen anzeigen' }))
    const items = table.getAllByRole('listitem')
    expect(items.length).toBeLessThan(40)
    expect(items[0].getAttribute('aria-setsize')).toBe('900')
  })

  it('says before the button what a value overwrites, and that nothing was rehearsed', () => {
    const calculated = rows(2).map((row) => ({ ...row, beforeStatus: 'calculated' as const, afterStatus: 'own' as const }))
    draw(<ChangeBody change={change({ changes: calculated, rehearsed: false })} />)
    expect(screen.getByTestId('cad-replaces-formula').textContent).toMatch(/^2 Werte werden bisher berechnet/)
    expect(screen.getByText('Für diese Änderung konnte Archicad keine Vorschau erstellen.')).toBeTruthy()
  })

  it('claims neither success nor failure when the outcome is unknown, and offers no retry', () => {
    const onAsk = vi.fn()
    draw(<Opened change={change({ status: 'unknown' })} onAsk={onAsk} />)
    expect(screen.getByText('Unklar, ob die Änderung übernommen wurde')).toBeTruthy()
    expect(screen.queryByText('In Archicad übernommen')).toBeNull()
    expect(screen.queryByRole('button', { name: /übernehmen|erneut|Neu ausrechnen/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Nachsehen lassen' }))
    expect(onAsk.mock.calls[0][0]).toContain('Ändere dabei nichts')
  })

  it('says nothing was changed only when Archicad said so', () => {
    const refused = (changed: 'none' | 'unknown') => change({ status: 'refused', outcome: { error: { code: 'refused', message: 'x', changed } } })
    const { unmount } = draw(<Opened change={refused('none')} />)
    expect(screen.getByText('Am Modell wurde nichts geändert.')).toBeTruthy()
    unmount()
    draw(<Opened change={refused('unknown')} />)
    expect(screen.queryByText('Am Modell wurde nichts geändert.')).toBeNull()
  })

  it('names the elements that were edited since, and what they are now', () => {
    const conflicts = [{ guid: 'g', type: 'Wall', elementId: 'AW-7', field: 'Aufbau', seen: 'AW 20', now: 'AW 30' }]
    const error = { code: 'drift' as const, message: 'x', changed: 'none' as const }
    draw(<Opened change={change({ status: 'refused', outcome: { error, conflicts } })} />)
    expect(screen.getByTestId('cad-conflicts').textContent).toBe('AW-7: Aufbau war AW 20, ist jetzt AW 30')
  })

  it('shows what changed without being announced, and names the undo step where it cannot take it back', () => {
    const alsoChanged = rows(2).map((row) => ({ ...row, guid: `other-${row.guid}` }))
    const outcome = { verified: 3, unverified: 0, undoName: 'Schritt X', alsoChanged }
    draw(<Opened change={change({ status: 'applied', outcome })} onChanged={vi.fn()} />)
    expect(screen.getByTestId('cad-also-changed').textContent).toMatch(/^Nicht angekündigt, aber auch geändert:2 Wände/)
    expect(screen.queryByRole('button', { name: /Zurücknehmen/ })).toBeNull()
    expect(screen.getByText(/„Schritt X“/)).toBeTruthy()
  })

  it('takes an applied change back with one press', async () => {
    const applied = change({ status: 'applied', revertible: true })
    const revert = vi.fn<CadClient['revert']>(() => Promise.resolve(applied))
    const onChanged = vi.fn()
    draw(<Opened change={applied} onChanged={onChanged} />, client({ revert }))
    fireEvent.click(screen.getByRole('button', { name: /Zurücknehmen/ }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
    expect(revert).toHaveBeenCalledWith('p1', 'c1')
  })
})

const showing = (models: CadModelView[]): Promise<CadConnectionView> => Promise.resolve({ sharesModels: true, officeReports: 'on', installers: [], devices: [], models })

describe('the doorway', () => {
  beforeEach(() => {
    window.CadHost = {
      getStatus: () => Promise.resolve(JSON.stringify({ type: 'status', state: 'connected' })),
      connect: () => Promise.resolve(null),
      openInBrowser: () => Promise.resolve(null),
    }
  })
  afterEach(() => {
    delete window.CadHost
  })
  const model: CadModelView = {
    deviceId: 'd',
    instanceId: 'i',
    deviceName: null,
    projectKey: 'k',
    projectName: 'Lindengasse_12_Wohnbau.pln',
    projectKind: 'solo',
    cadVersion: '28',
    warning: null,
    selection: null,
    highlighted: false,
    linkedProjectId: null,
    linkedProjectName: null,
    linkedModelId: null,
    shares: null,
  }

  it('asks once which project the model belongs to, then goes there', async () => {
    const onProject = vi.fn()
    let linkedTo: string | null = null
    const link = vi.fn<CadClient['link']>((projectId) => {
      linkedTo = projectId
      return Promise.resolve()
    })
    draw(
      <CadDoorway onProject={onProject} loadProjects={() => Promise.resolve([{ id: 'p7', name: 'Wohnbau Lindengasse' }] as ProjectListItem[])} />,
      client({ link, connection: () => showing([{ ...model, linkedProjectId: linkedTo }]) })
    )
    expect(onProject).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: /Wohnbau Lindengasse/ }))
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('p7'))
    expect(link).toHaveBeenCalledWith('p7', 'k', undefined)
  })

  it('makes the project after the name of the model, once, even when linking needs a second press', async () => {
    const createProject = vi.fn(() => Promise.resolve('p9'))
    const link = vi.fn<CadClient['link']>().mockRejectedValueOnce(new ApiRequestError('x', 503, 'timeout', {})).mockResolvedValue(undefined)
    draw(
      <CadDoorway onProject={vi.fn()} office={{ ...NO_OFFICE, canCreateProjects: true }} loadProjects={() => Promise.resolve([])} />,
      client({ createProject, link, connection: () => showing([model]) })
    )
    const make = await screen.findByRole('button', { name: 'Projekt „Lindengasse 12 Wohnbau“ anlegen' })
    fireEvent.click(make)
    await screen.findByRole('alert')
    fireEvent.click(make)
    await waitFor(() => expect(link).toHaveBeenCalledTimes(2))
    expect(createProject).toHaveBeenCalledExactlyOnceWith('Lindengasse 12 Wohnbau')
    expect(link).toHaveBeenLastCalledWith('p9', 'k', undefined)
  })
})

describe('the first start in the CAD program', () => {
  it('asks for the connection by itself on the first start only', async () => {
    window.localStorage.clear()
    const connect = vi.fn(() => Promise.resolve(null))
    const status = JSON.stringify({ type: 'status', state: 'not-connected' })
    window.CadHost = { getStatus: () => Promise.resolve(status), connect, openInBrowser: () => Promise.resolve(null) }
    const createCode = () => Promise.resolve({ code: 'c', expiresAt: '2026-12-22T10:00:00Z' })
    const own = () => client({ createCode, connection: () => showing([]) })
    const first = draw(<CadDoorway onProject={vi.fn()} />, own())
    await waitFor(() => expect(connect).toHaveBeenCalledExactlyOnceWith('c'))
    first.unmount()
    draw(<CadDoorway onProject={vi.fn()} />, own())
    await screen.findByRole('button', { name: 'Archicad verbinden' })
    expect(connect).toHaveBeenCalledTimes(1)
    delete window.CadHost
  })
})

describe('the elements an answer highlighted', () => {
  it('shows the same elements again, and leaves ending the colours to the one press above the message field', async () => {
    const show = vi.fn(() => Promise.resolve({ shown: 57, notFound: 0 }))
    const shown = vi.fn(() => Promise.resolve({ elements: 57, showing: true, paintedNothing: false, plan: null }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ show, shown }))
    expect(await screen.findByText('57 Elemente hervorgehoben')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hervorhebung beenden' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'In Archicad zeigen' }))
    expect(show).toHaveBeenLastCalledWith('p1', { mode: 'highlight', zoom: true, groups: [], again: 'a1' })
  })

  it('is not there for an answer that showed nothing', async () => {
    const shown = vi.fn(() => Promise.resolve({ elements: 0, showing: false, paintedNothing: false, plan: null }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ shown }))
    await waitFor(() => expect(shown).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
  })
})
