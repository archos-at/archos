import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { useChatStore } from '@/features/chat/store'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import type { CadChangeRow, CadChangeView, CadModelView } from '@/lib/cad/wire'
import { CadClientProvider } from '../hooks/client-context'
import { useShownStore } from '../hooks/shown-element'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { ChangeBody } from './change-body'
import { CadDoorway } from './doorway'
import { ModelStarters } from './model-starters'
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

const change = (over: Partial<CadChangeView> = {}): CadChangeView => ({
  id: 'c1',
  projectId: 'p1',
  cadProjectName: 'Lindengasse',
  title: 'Trennwände auf EI 90',
  status: 'previewed',
  changes: rows(3),
  outcome: null,
  createdAt: '2026-12-22T10:00:00Z',
  finishedAt: null,
  ...over,
})

const client = (over: Partial<CadClient> = {}): CadClient => ({
  ...HTTP_CAD_CLIENT,
  live: false,
  show: vi.fn(() => Promise.resolve({ shown: 1, notFound: 0 })),
  ...over,
})

const draw = (children: ReactNode, own: CadClient = client()) =>
  render(
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de" fixedLocale>
        <CadClientProvider value={own}>{children}</CadClientProvider>
      </I18nProvider>
    </AppConfigProvider>
  )

const showing = (name: string) => screen.getByTitle(`${name} in Archicad zeigen`)
const openRows = () => fireEvent.click(screen.getByRole('button', { name: /Werte einzeln/ }))

beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))

describe('a change', () => {
  it('says how many elements change, from what to what, before any row is opened', () => {
    const mixed = [...rows(2), { ...rows(3)[2], before: null }]
    draw(<ChangeBody change={change({ changes: mixed })} />)
    expect(screen.getAllByRole('status')[0].textContent).toContain('3 Elemente')
    const groups = screen.getByTestId('cad-change-groups')
    expect(groups.textContent).toContain('Feuerwiderstand3 Wände')
    expect(groups.textContent).toContain('EI 60, leer')
    expect(groups.textContent).toContain('EI 90')
    expect(screen.queryByTestId('cad-change-table')).toBeNull()
  })

  it('shows every element of the change with one press, and ends it with the same button', async () => {
    const own = client()
    draw(<ChangeBody change={change()} />, own)
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    expect(vi.mocked(own.show).mock.calls[0][1].groups[0].guids).toEqual(['guid-1', 'guid-2', 'guid-3'])
    expect(await screen.findByText('In Archicad hervorgehoben')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Aufheben' }))
    await waitFor(() => expect(vi.mocked(own.show).mock.calls[1][1]).toMatchObject({ mode: 'clear' }))
  })

  it('does not offer to show an element it has already deleted', () => {
    const gone: CadChangeRow[] = [{ ...rows(1)[0], action: 'delete', field: null }]
    draw(<ChangeBody change={change({ status: 'applied', changes: gone })} />)
    expect(screen.queryByRole('button', { name: 'In Archicad zeigen' })).toBeNull()
    expect(screen.getByText('Gelöscht')).toBeTruthy()
  })

  it('marks the pressed row before Archicad has answered, and clears it on a second press', async () => {
    let answer: (value: { shown: number; notFound: number }) => void = () => undefined
    const show = vi.fn<CadClient['show']>(() => new Promise((resolve) => (answer = resolve)))
    draw(<ChangeBody change={change()} />, client({ show }))
    openRows()
    fireEvent.click(showing('IW-2'))
    expect(showing('IW-2').getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(show.mock.calls[0][0]).toBe('p1')
    expect(show.mock.calls[0][1]).toMatchObject({
      mode: 'highlight',
      groups: [{ guids: ['guid-2'] }],
    })
    await act(async () => answer({ shown: 1, notFound: 0 }))
    fireEvent.click(showing('IW-2'))
    expect(showing('IW-2').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(show.mock.calls[1][1]).toMatchObject({ mode: 'clear' }))
  })

  it('walks the rows with the arrow keys and asks only for the one it rests on', async () => {
    const own = client()
    draw(<ChangeBody change={change()} />, own)
    openRows()
    fireEvent.click(showing('IW-1'))
    fireEvent.keyDown(showing('IW-1'), { key: 'ArrowDown' })
    fireEvent.keyDown(showing('IW-2'), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(showing('IW-3'))
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    expect(vi.mocked(own.show).mock.calls[0][1].groups[0].guids).toEqual(['guid-3'])
  })

  it('says quietly when the element is not in the open model, or Archicad is busy', async () => {
    draw(
      <ChangeBody change={change()} />,
      client({ show: () => Promise.resolve({ shown: 0, notFound: 1 }) })
    )
    openRows()
    fireEvent.click(showing('IW-1'))
    expect(await screen.findByText('Im geöffneten Modell nicht gefunden')).toBeTruthy()
  })

  it('keeps the reason when the highlight was refused', async () => {
    draw(
      <ChangeBody change={change()} />,
      client({ show: () => Promise.reject(new ApiRequestError('raw text', 503, 'unavailable')) })
    )
    openRows()
    fireEvent.click(showing('IW-1'))
    expect(await screen.findByText(/Archicad ist beschäftigt/)).toBeTruthy()
    expect(screen.queryByText(/raw text/)).toBeNull()
  })

  it('folds a long change and draws only part of it when unfolded', () => {
    draw(<ChangeBody change={change({ changes: rows(900) })} />)
    openRows()
    const table = within(screen.getByTestId('cad-change-table'))
    expect(table.getAllByRole('listitem').length).toBeLessThan(10)
    fireEvent.click(screen.getByRole('button', { name: 'Alle 900 Zeilen anzeigen' }))
    const items = table.getAllByRole('listitem')
    expect(items.length).toBeLessThan(40)
    expect(items[0].getAttribute('aria-setsize')).toBe('900')
  })

  it('counts what was confirmed and names the undo step', () => {
    draw(
      <ChangeBody
        change={change({
          status: 'applied',
          outcome: { verified: 2, unverified: 1, undoName: 'Schritt X' },
        })}
      />
    )
    expect(screen.getByText('2 von 3 Werten im Modell bestätigt.')).toBeTruthy()
    expect(screen.getByText(/1 Wert ließ sich nicht bestätigen/)).toBeTruthy()
    expect(screen.getByText(/„Schritt X“/)).toBeTruthy()
  })

  it('claims neither success nor failure when the outcome is unknown, and offers no retry', () => {
    const onAsk = vi.fn()
    draw(<ChangeBody change={change({ status: 'unknown' })} onAsk={onAsk} />)
    expect(screen.getByText('Unklar, ob die Änderung übernommen wurde')).toBeTruthy()
    expect(screen.queryByText('In Archicad übernommen')).toBeNull()
    expect(screen.queryByRole('button', { name: /übernehmen|erneut|Neu vorschlagen/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Nachsehen lassen' }))
    expect(onAsk.mock.calls[0][0]).toContain('Ändere dabei nichts')
  })

  it('says nothing was changed only when Archicad said so', () => {
    const refused = (changed: 'none' | 'unknown') =>
      change({ status: 'refused', outcome: { error: { code: 'refused', message: 'x', changed } } })
    const { unmount } = draw(<ChangeBody change={refused('none')} />)
    expect(screen.getByText('Am Modell wurde nichts geändert.')).toBeTruthy()
    unmount()
    draw(<ChangeBody change={refused('unknown')} />)
    expect(screen.queryByText('Am Modell wurde nichts geändert.')).toBeNull()
  })
})

describe('the first questions about an open model', () => {
  const asked = () => screen.getAllByRole('button').map((button) => button.textContent)

  it('offers the selection only when something is selected, and puts the whole question into the field', () => {
    const { unmount } = draw(<ModelStarters model={{ name: 'Lindengasse', selected: 0 }} />)
    expect(asked()).toEqual(['Modell prüfen', 'Fehlende Angaben', 'Überblick'])
    fireEvent.click(screen.getByRole('button', { name: 'Modell prüfen' }))
    expect(useChatStore.getState().consumeComposerPrefill()?.text).toContain('„Lindengasse“')
    unmount()
    draw(<ModelStarters model={{ name: 'Lindengasse', selected: 4 }} />)
    expect(asked()).toEqual(['Auswahl prüfen', 'Modell prüfen', 'Fehlende Angaben'])
  })
})

describe('the doorway', () => {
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
    linkedProjectId: null,
    linkedProjectName: null,
  }
  const showing = (models: CadModelView[]) => Promise.resolve({ devices: [], models })

  it('goes straight to the project a linked model belongs to', async () => {
    const onProject = vi.fn()
    draw(
      <CadDoorway onProject={onProject} />,
      client({ connection: () => showing([{ ...model, linkedProjectId: 'p1' }]) })
    )
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('p1'))
    expect(onProject).toHaveBeenCalledTimes(1)
  })

  it('asks once which project the model belongs to, then goes there', async () => {
    const onProject = vi.fn()
    let linkedTo: string | null = null
    const link = vi.fn<CadClient['link']>((projectId) => {
      linkedTo = projectId
      return Promise.resolve()
    })
    draw(
      <CadDoorway
        onProject={onProject}
        loadProjects={() =>
          Promise.resolve([{ id: 'p7', name: 'Wohnbau Lindengasse' }] as ProjectListItem[])
        }
      />,
      client({ link, connection: () => showing([{ ...model, linkedProjectId: linkedTo }]) })
    )
    expect(onProject).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: /Wohnbau Lindengasse/ }))
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('p7'))
    expect(link).toHaveBeenCalledWith('p7', 'k')
  })
})

describe('the elements an answer highlighted', () => {
  it('ends the highlight, and shows the same elements again', async () => {
    const show = vi.fn(() => Promise.resolve({ shown: 57, notFound: 0 }))
    const shown = vi.fn(() => Promise.resolve({ elements: 57, showing: true }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ show, shown }))
    fireEvent.click(await screen.findByRole('button', { name: 'Aufheben' }))
    expect(show).toHaveBeenLastCalledWith('p1', { mode: 'clear', zoom: false, groups: [] })
    fireEvent.click(await screen.findByRole('button', { name: 'In Archicad zeigen' }))
    expect(show).toHaveBeenLastCalledWith('p1', { mode: 'highlight', zoom: true, groups: [], again: 'a1' })
    expect(await screen.findByText('57 Elemente hervorgehoben')).toBeTruthy()
  })

  it('goes back to what the model shows when Archicad does not answer', async () => {
    const show = vi.fn(() => Promise.reject(new ApiRequestError('x', 503, 'timeout', {})))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ show, shown: () => Promise.resolve({ elements: 2, showing: false }) }))
    fireEvent.click(await screen.findByRole('button', { name: 'In Archicad zeigen' }))
    expect(await screen.findByText(/nicht rechtzeitig geantwortet/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'In Archicad zeigen' })).toBeTruthy()
  })

  it('is not there for an answer that showed nothing', async () => {
    const shown = vi.fn(() => Promise.resolve({ elements: 0, showing: false }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ shown }))
    await waitFor(() => expect(shown).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
  })
})
