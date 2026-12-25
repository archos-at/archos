import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Activity, useEffect, useRef, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import type { CadChangeRow, CadConnectionView, CadModelView } from '@/lib/cad/wire'
import { CadClientProvider } from '../hooks/client-context'
import { useChangeSelection, useTakenOutStore } from '../hooks/use-change-selection'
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

const Chosen = ({ change: chosen }: { change: ChangeOnCard }) => (
  <ChangeBody change={chosen} selection={useChangeSelection(chosen.id, chosen)} />
)

const ChosenWithDetails = ({ change: chosen }: { change: ChangeOnCard }) => {
  const selection = useChangeSelection(chosen.id, chosen)
  return (
    <>
      <ChangeBody change={chosen} selection={selection} />
      <ChangeDetails change={chosen} selection={selection} />
    </>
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
    expect(within(groups).getAllByRole('listitem').map((line) => line.textContent)).toEqual([
      '1 ×bisherleer',
      '2 ×bisherEI 60',
    ])
    expect(screen.queryByTestId('cad-change-table')).toBeNull()
  })

  it('counts in its details the elements that stay in, of all of them, once some are left out', () => {
    useTakenOutStore.setState({ byChange: { partly: ['guid-1'] } })
    draw(<ChosenWithDetails change={change({ id: 'partly' })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByTestId('cad-change-groups').textContent).toContain('Feuerwiderstand2 von 3 Wänden')
  })

  it('sets the number large where the sentence begins with it, and adds none of its own', () => {
    const { unmount } = draw(<ChangeBody change={change({ title: '3 Trennwände auf EI 90' })} />)
    expect(screen.getByRole('status').textContent).toBe('3Trennwände auf EI 90')
    unmount()
    draw(<ChangeBody change={change()} />)
    expect(screen.getByRole('status').textContent).toBe('Trennwände auf EI 90')
  })

  it('shows every element of the change with one press and again with the next, and leaves ending the colours to the one press above the message field', async () => {
    const own = client()
    draw(<Opened change={change()} />, own)
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    expect(vi.mocked(own.show).mock.calls[0][1].groups[0].guids).toEqual(['guid-1', 'guid-2', 'guid-3'])
    expect(await screen.findByText('In Archicad hervorgehoben')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Hervorhebung beenden' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(vi.mocked(own.show).mock.calls[1][1]).toMatchObject({ mode: 'highlight', zoom: true }))
  })

  it('opens the view the card shows, and says so when nothing of it is visible there', async () => {
    const own = client({ show: vi.fn(() => Promise.resolve({ shown: 0, notFound: 0 })) })
    const wall = { guid: 'guid-1', type: 'Wall', points: [[0, 0], [4, 0], [4, 1], [0, 1]] as const, closed: true, role: 'changed' as const }
    const plan = { story: 1, storyName: '1. OG', shapes: [wall] }
    draw(<Opened change={change({ picture: { plan, composites: {} } })} />, own)
    expect(screen.queryByRole('radio', { name: '3D' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    await waitFor(() => expect(vi.mocked(own.show).mock.calls[0][1]).toMatchObject({ window: 'plan', zoom: true }))
    expect(await screen.findByText('In Archicad gerade ausgeblendet')).toBeTruthy()
  })

  it('opens the floor plan in the program, and the 3D window only once the person chose the view in space', async () => {
    const own = client()
    const wall = { guid: 'guid-1', type: 'Wall', points: [[0, 0], [4, 0], [4, 1], [0, 1]] as const, closed: true, role: 'changed' as const, base: 0, height: 2.8 }
    const picture = { plan: { story: 1, storyName: '1. OG', shapes: [wall] }, composites: {} }
    draw(<Opened change={change({ picture })} />, own)
    const press = () => fireEvent.click(screen.getByRole('button', { name: 'In Archicad zeigen' }))
    expect(screen.getByTestId('cad-story-space')).toBeTruthy()
    press()
    await waitFor(() => expect(vi.mocked(own.show).mock.calls.at(-1)?.[1]).toMatchObject({ window: 'plan' }))
    press()
    fireEvent.click(screen.getByRole('radio', { name: 'Grundriss' }))
    fireEvent.click(screen.getByRole('radio', { name: '3D' }))
    await screen.findByRole('button', { name: 'In Archicad zeigen' })
    press()
    await waitFor(() => expect(vi.mocked(own.show).mock.calls.at(-1)?.[1]).toMatchObject({ window: '3d' }))
  })

  it('takes a wall out and back in on the story in space, and keeps that in the plan', () => {
    const wall = (guid: string, y: number) => ({
      guid, type: 'Wall', closed: true, role: 'changed' as const, base: 0, height: 2.8,
      points: [[0, y], [4, y], [4, y + 0.4], [0, y + 0.4]] as [number, number][],
    })
    const plan = { story: 1, storyName: '1. OG', shapes: [wall('guid-1', 0), wall('guid-2', 5), wall('guid-3', 10)] }
    draw(<Chosen change={change({ id: 'in-space', picture: { plan, composites: {} } })} />)
    expect(screen.getByTestId('cad-story-space').querySelectorAll('[data-tone="changes"]')).toHaveLength(3)
    fireEvent.click(screen.getAllByRole('checkbox', { name: /IW-2/ })[0])
    expect(screen.getByTestId('cad-story-space').querySelectorAll('[data-tone="stays"]')).toHaveLength(1)
    expect(screen.getAllByRole('checkbox', { name: /IW-2/ })[0].getAttribute('aria-checked')).toBe('false')
  })

  it('draws what is new and what goes in a colour of its own, and says which it is', () => {
    const wall = (guid: string | null) => ({ guid, type: 'Wall', points: [[0, 0], [4, 0], [4, 1], [0, 1]] as const, closed: true, role: 'changed' as const })
    const drawn = (guid: string | null, action: CadChangeRow['action'], type = 'Wall') => {
      const plan = { story: 1, storyName: '1. OG', shapes: [wall(guid)] }
      const { container, unmount } = draw(<Chosen change={change({ changes: [{ ...rows(1)[0], guid, action, type }], picture: { plan, composites: {} } })} />)
      const tones = [...container.querySelectorAll('[data-tone]')].map((one) => one.getAttribute('data-tone'))
      const said = ['Neu', 'wird beschriftet', 'wird gelöscht'].filter((word) => screen.queryByText(word))
      unmount()
      return { tones: [...new Set(tones)], said }
    }
    expect(drawn(null, 'create')).toEqual({ tones: ['added'], said: ['Neu'] })
    expect(drawn(null, 'create', 'Label')).toEqual({ tones: ['added'], said: ['wird beschriftet'] })
    expect(drawn('guid-1', 'delete')).toEqual({ tones: ['removed'], said: ['wird gelöscht'] })
  })

  it('says that a build-up is still to be made only until it is there', () => {
    const composites = { 'AW neu': { thickness: 0.4, layers: [{ name: 'Ziegel', thickness: 0.4, core: true }], isNew: true } }
    const said = (status: 'previewed' | 'applied'): boolean => {
      const picture = { plan: null, composites }
      const { unmount } = draw(<ChangeBody change={change({ status, changes: [{ ...rows(1)[0], after: 'AW neu' }], picture, outcome: { verified: 1, unverified: 0, undoName: '' } })} />)
      const found = screen.queryByText(/gibt es in diesem Projekt noch nicht/) !== null
      unmount()
      return found
    }
    expect([said('previewed'), said('applied')]).toEqual([true, false])
  })

  it('does not offer to show an element it has already deleted', () => {
    const gone: CadChangeRow[] = [{ ...rows(1)[0], action: 'delete', field: null }]
    draw(<Opened change={change({ status: 'applied', changes: gone })} />)
    expect(screen.queryByRole('button', { name: 'In Archicad zeigen' })).toBeNull()
    expect(screen.getByText('Gelöscht')).toBeTruthy()
  })

  it('marks the pressed row before Archicad has answered, and clears it on a second press', async () => {
    let answer: (value: { shown: number; notFound: number }) => void = () => undefined
    const show = vi.fn<CadClient['show']>(() => new Promise((resolve) => (answer = resolve)))
    draw(<Opened change={change()} />, client({ show }))
    openRows()
    fireEvent.click(rowOf('IW-2'))
    expect(rowOf('IW-2').getAttribute('aria-pressed')).toBe('true')
    await waitFor(() => expect(show).toHaveBeenCalledTimes(1))
    expect(show.mock.calls[0][0]).toBe('p1')
    expect(show.mock.calls[0][1]).toMatchObject({
      mode: 'highlight',
      groups: [{ guids: ['guid-2'] }],
    })
    await act(async () => answer({ shown: 1, notFound: 0 }))
    fireEvent.click(rowOf('IW-2'))
    expect(rowOf('IW-2').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(show.mock.calls[1][1]).toMatchObject({ mode: 'clear' }))
  })

  it('walks the rows with the arrow keys and leaves the drawing in the CAD program as it is', async () => {
    const own = client()
    draw(<Opened change={change()} />, own)
    openRows()
    fireEvent.keyDown(rowOf('IW-1'), { key: 'ArrowDown' })
    fireEvent.keyDown(rowOf('IW-2'), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(rowOf('IW-3'))
    fireEvent.click(rowOf('IW-3'))
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    expect(vi.mocked(own.show).mock.calls[0][1].groups[0].guids).toEqual(['guid-3'])
  })

  it('says quietly when the element is not in the open model, or Archicad is busy', async () => {
    draw(
      <Opened change={change()} />,
      client({ show: () => Promise.resolve({ shown: 0, notFound: 1 }) })
    )
    openRows()
    fireEvent.click(rowOf('IW-1'))
    expect(await screen.findByText('Im geöffneten Modell nicht gefunden')).toBeTruthy()
  })

  it('keeps the reason when the highlight was refused', async () => {
    draw(
      <Opened change={change()} />,
      client({ show: () => Promise.reject(new ApiRequestError('raw text', 503, 'unavailable')) })
    )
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

  it('counts what was confirmed and names the undo step', () => {
    draw(
      <Opened
        change={change({
          status: 'applied',
          outcome: { verified: 2, unverified: 1, undoName: 'Schritt X' },
        })}
      />
    )
    expect(screen.getByText('2 von 3 Werten nachgemessen.')).toBeTruthy()
    expect(screen.getByText(/1 Wert ließ sich nicht bestätigen/)).toBeTruthy()
    expect(screen.getByText(/„Schritt X“/)).toBeTruthy()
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

  it('names the step that was not carried out and lets the agent do the rest', () => {
    const onAsk = vi.fn()
    const missed = [{ guid: null, field: null, message: 'No such layout.', note: 'Der Grundriss kommt auf das Blatt.' }]
    draw(<Opened change={change({ status: 'applied', outcome: { verified: 1, unverified: 1, missed } })} onAsk={onAsk} />)
    expect(screen.getByText('Nur teilweise übernommen')).toBeTruthy()
    expect(screen.getByTestId('cad-not-done').textContent).toContain('Der Grundriss kommt auf das Blatt.')
    expect(screen.queryByText(/ließ sich nicht bestätigen/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Rest nachholen' }))
    expect(onAsk.mock.calls[0][0]).toContain('was noch fehlt')
  })

  it('asks the agent for a new proposal once a change was refused', () => {
    const onAsk = vi.fn()
    const { container } = draw(<Opened change={change({ status: 'refused' })} onAsk={onAsk} />)
    fireEvent.click(screen.getByRole('button', { name: 'Neu ausrechnen' }))
    expect(onAsk.mock.calls[0][0]).toContain('Trennwände auf EI 90')
    expect(container.querySelector('[data-attr="cad-change-propose-again"]')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Nachsehen lassen' })).toBeNull()
  })

  it('takes every element in again with one press, in the picture and below it', () => {
    const wall = { guid: 'guid-1', type: 'Wall', points: [[0, 0], [4, 0], [4, 1], [0, 1]] as const, closed: true, role: 'changed' as const }
    const plan = { story: 1, storyName: '1. OG', shapes: [wall] }
    const proposal = change({ id: 'all-in', picture: { plan, composites: {} } })
    draw(<ChosenWithDetails change={proposal} />)
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    const element = () => screen.getByRole('checkbox', { name: /^IW-1\b/ })
    for (const name of ['Dazunehmen', 'Alle wieder aufnehmen']) {
      fireEvent.click(element())
      expect(element()).toHaveAttribute('aria-checked', 'false')
      fireEvent.click(screen.getByRole('button', { name }))
      expect(element()).toHaveAttribute('aria-checked', 'true')
    }
  })

  it('says nothing was changed only when Archicad said so', () => {
    const refused = (changed: 'none' | 'unknown') =>
      change({ status: 'refused', outcome: { error: { code: 'refused', message: 'x', changed } } })
    const { unmount } = draw(<Opened change={refused('none')} />)
    expect(screen.getByText('Am Modell wurde nichts geändert.')).toBeTruthy()
    unmount()
    draw(<Opened change={refused('unknown')} />)
    expect(screen.queryByText('Am Modell wurde nichts geändert.')).toBeNull()
  })
})

describe('the decision about a change', () => {
  it('says why, and what is not in it with the reason', () => {
    const leftOut = ['A', 'B', 'C'].map((what) => ({ what, why: `Grund ${what}` }))
    draw(<Opened change={change({ reason: 'Weil es verlangt war.', leftOut })} />)
    expect(screen.getByText('Weil es verlangt war.')).toBeTruthy()
    const list = within(screen.getByTestId('cad-left-out'))
    expect(list.getAllByRole('listitem')).toHaveLength(2)
    fireEvent.click(list.getByRole('button', { name: '1 weiteres anzeigen' }))
    expect(list.getByText(': Grund C')).toBeTruthy()
  })

  it('shows what changed without being announced, and names the undo step where it cannot take it back', () => {
    const alsoChanged = rows(2).map((row) => ({ ...row, guid: `other-${row.guid}` }))
    const outcome = { verified: 3, unverified: 0, undoName: 'Schritt X', alsoChanged }
    draw(<Opened change={change({ status: 'applied', outcome })} onChanged={vi.fn()} />)
    expect(screen.getByText('Nicht angekündigt, aber auch geändert: 2 Wände')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Zurücknehmen/ })).toBeNull()
    expect(screen.getByText(/„Schritt X“/)).toBeTruthy()
  })

  it('tells calmly, by kind, which openings went along with their wall', () => {
    const along = rows(3).map((row, index) => ({ ...row, guid: `opening-${index}`, action: 'modify' as const, type: index < 2 ? 'Window' : 'Door' }))
    const outcome = { verified: 3, unverified: 0, undoName: 'Schritt X', alsoChanged: along }
    draw(<ChangeBody change={change({ status: 'applied', outcome })} />)
    expect(screen.getByTestId('cad-followed').textContent).toBe('2 Fenster und 1 Tür sind mitgegangen')
    expect(screen.queryByTestId('cad-also-changed')).toBeNull()
  })

  it('names what else changed on the elements of the change, and never as if it were other elements', () => {
    const own = rows(2).map((row) => ({ ...row, action: 'modify' as const, field: 'referenceLineLocation', before: 'Außen', after: 'Mitte' }))
    const outcome = { verified: 3, unverified: 0, undoName: '', alsoChanged: own }
    const { unmount } = draw(<ChangeBody change={change({ status: 'applied', outcome })} />)
    expect(screen.getByTestId('cad-own-changed').textContent).toBe('Archicad hat dabei an denselben Elementen angepasst: Referenzlinie bei 2 der 3 (Außen → Mitte)')
    expect(screen.queryByTestId('cad-also-changed')).toBeNull()
    unmount()
    const raised = rows(2).map((row) => ({ ...row, action: 'modify' as const, field: 'topOffset', before: 0.2, after: 0.21 }))
    const further = draw(<ChangeBody change={change({ status: 'applied', outcome: { ...outcome, alsoChanged: raised } })} />)
    expect(screen.getByTestId('cad-own-changed').textContent).toBe('Archicad hat dabei an denselben Elementen angepasst: Abstand oben bei 2 der 3 (20\u00A0cm → 21\u00A0cm)')
    further.unmount()
    draw(<ChangeBody change={change({ status: 'applied', outcome, revertedBy: 'back', stays: ['referenceLineLocation'] })} />)
    expect(screen.getByTestId('cad-stays').textContent).toBe('Geblieben ist:Referenzlinie')
  })

  it('names before the button the field it writes, so that an ID is not taken for a door number', () => {
    const numbered = rows(2).map((row) => ({ ...row, field: 'General_ElementID', before: 'F-01', after: 'T-01' }))
    const { unmount } = draw(<ChangeBody change={change({ changes: numbered })} />)
    expect(screen.getByTestId('cad-written-fields').textContent).toBe('Ändert: Element-ID (F-01 → T-01)')
    unmount()
    draw(<ChangeBody change={change({ changes: rows(2).map((row) => ({ ...row, action: 'delete' as const, field: null })) })} />)
    expect(screen.queryByTestId('cad-written-fields')).toBeNull()
  })

  it('says before the button what a value overwrites, and that nothing was rehearsed', () => {
    const calculated = rows(2).map((row) => ({ ...row, beforeStatus: 'calculated' as const, afterStatus: 'own' as const }))
    draw(<ChangeBody change={change({ changes: calculated, rehearsed: false, outdatedZones: [{ guid: 'z' }] })} />)
    expect(screen.getByTestId('cad-replaces-formula').textContent).toMatch(/^2 Werte werden bisher berechnet/)
    expect(screen.getByTestId('cad-zones-planned').textContent).toBe('1 Raum wird mit aktualisiert')
    expect(screen.getByText('Für diese Änderung konnte Archicad keine Vorschau erstellen.')).toBeTruthy()
  })

  it('names the rooms that change along, and counts those beyond the third', () => {
    const outdatedZones = ['Empfang', 'Teeküche', 'Büro', 'Archiv'].map((name, at) => ({ guid: name, number: `1.0${at + 1}`, name }))
    draw(<ChangeBody change={change({ outdatedZones })} />)
    expect(screen.getByTestId('cad-zones-planned').textContent).toBe(
      '4 Räume werden mit aktualisiert: 1.01 Empfang, 1.02 Teeküche, 1.03 Büro und 1 weiteres'
    )
  })

  it('marks the rooms that change along with the sign of what goes along, never with a box that reads as a checkbox', () => {
    const picture = { plan: null, composites: {}, carried: [{ type: 'Door', count: 1 }] }
    draw(<ChangeBody change={change({ outdatedZones: [{ guid: 'z', number: '1.01', name: 'Empfang' }], picture })} />)
    const signOf = (testId: string) => screen.getByTestId(testId).querySelector('svg')?.getAttribute('class') ?? ''
    expect(signOf('cad-zones-planned')).toBe(signOf('cad-carried'))
    expect(signOf('cad-zones-planned')).not.toMatch(/square|box|check/)
  })

  it('says calmly that the rooms are still being updated when the change is done', () => {
    const outcome = { verified: 3, unverified: 0, undoName: 'X', outdatedZones: [{ guid: 'a' }, { guid: 'b' }], zonesFollow: true }
    draw(<ChangeBody change={change({ status: 'applied', outcome })} />)
    expect(screen.getByTestId('cad-zones-following').textContent).toBe('2 Räume werden mit aktualisiert')
    expect(screen.queryByTestId('cad-zones-left')).toBeNull()
  })

  it('counts the rooms that were updated, and warns only of those that were not', () => {
    const outcome = { verified: 3, unverified: 0, undoName: 'X', updatedZones: [{ guid: 'a' }, { guid: 'b' }], outdatedZones: [] }
    const { unmount } = draw(<ChangeBody change={change({ status: 'applied', outcome })} />)
    expect(screen.getByTestId('cad-zones-updated').textContent).toBe('2 Räume aktualisiert')
    expect(screen.queryByTestId('cad-zones-left')).toBeNull()
    expect(screen.getByText(/zweimal .*: zuerst die Räume, dann die Änderung/)).toBeTruthy()
    unmount()
    draw(<ChangeBody change={change({ status: 'applied', outcome: { ...outcome, updatedZones: [], outdatedZones: [{ guid: 'a', number: '2.03', name: 'Wohnküche' }] } })} />)
    expect(screen.getByTestId('cad-zones-left').textContent).toMatch(/2\.03 Wohnküche hat noch die alte Raumfläche/)
    expect(screen.queryByTestId('cad-zones-updated')).toBeNull()
  })

  it.each([
    ['question', /Archicad fragt vermutlich etwas/],
    ['drawing', /Sie zeichnen gerade in Archicad/],
    ['away', /Archicad meldet sich nicht mehr/],
  ] as const)('says while it is applied that Archicad waits for the person: %s', (waiting, words) => {
    draw(<ChangeBody change={change({ status: 'applying', waiting })} />)
    expect(screen.getByTestId('cad-waiting').textContent).toMatch(words)
  })

  it('names the layers that could not be put back', () => {
    const layers = ['Tragwerk', 'Ausbau'].map((elementId) => ({ ...rows(1)[0], guid: null, type: 'Layer', elementId, action: 'modify' as const, field: null, before: null, after: null }))
    draw(<ChangeBody change={change({ status: 'applied', outcome: { verified: 3, unverified: 0, undoName: '', alsoChanged: layers } })} />)
    expect(screen.getByTestId('cad-also-changed').textContent).toBe('Nicht angekündigt, aber auch geändert: 2 Ebenen')
  })

  it('says in words what a new element takes from the setting of its tool', () => {
    const created = { ...rows(1)[0], action: 'create' as const, field: null, before: null, after: { height: 3, fromToolSettings: ['layerIndex'] } }
    draw(<Opened change={change({ changes: [created] })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Element ansehen' }))
    expect(document.body.textContent).toContain('Höhe: 3,00\u00A0m, aus der letzten Einstellung des Werkzeugs: Ebene')
  })

  it('does not offer to show a layout, which has no place in the model', () => {
    const layout = { ...rows(1)[0], guid: null, type: null, elementId: 'E-04 Ansichten', field: 'Layout umbenennen', before: null, after: null }
    draw(<Opened change={change({ changes: [layout] })} />)
    expect(screen.getByTestId('cad-change-groups').textContent).toContain('Layout umbenennen')
    expect(screen.queryByRole('button', { name: 'In Archicad zeigen' })).toBeNull()
  })

  it('names what changes in a drawing in the words of the office', () => {
    const label = { ...rows(1)[0], type: 'Label', field: 'text' }
    draw(<Opened change={change({ changes: [label] })} />)
    expect(screen.getByTestId('cad-change-groups').textContent).toContain('Text1 Etikett')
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

  it('names the elements that were edited since, and what they are now', () => {
    const conflicts = [
      { guid: 'g', type: 'Wall', elementId: 'AW-7', field: 'Aufbau', seen: 'AW 20', now: 'AW 30' },
    ]
    const error = { code: 'drift' as const, message: 'x', changed: 'none' as const }
    draw(<Opened change={change({ status: 'refused', outcome: { error, conflicts } })} />)
    expect(screen.getByTestId('cad-conflicts').textContent).toBe('AW-7: Aufbau war AW 20, ist jetzt AW 30')
    expect(screen.getByTestId('cad-conflict-names').textContent).toBe('Inzwischen geändert: AW-7')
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

  it('goes straight to the project a linked model belongs to', async () => {
    const onProject = vi.fn()
    draw(
      <CadDoorway onProject={onProject} />,
      client({ connection: () => showing([{ ...model, linkedProjectId: 'p1' }]) })
    )
    await waitFor(() => expect(onProject).toHaveBeenCalledWith('p1'))
    expect(onProject).toHaveBeenCalledTimes(1)
  })

  it('goes there again when the kept page is shown a second time', async () => {
    const onProject = vi.fn()
    const Kept = () => {
      const [away, setAway] = useState(false)
      return (
        <>
          <button onClick={() => setAway(!away)}>turn the page</button>
          <Activity mode={away ? 'hidden' : 'visible'}>
            <CadDoorway onProject={onProject} />
          </Activity>
        </>
      )
    }
    draw(<Kept />, client({ connection: () => showing([{ ...model, linkedProjectId: 'p1' }]) }))
    await waitFor(() => expect(onProject).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByText('turn the page'))
    fireEvent.click(screen.getByText('turn the page'))
    await waitFor(() => expect(onProject).toHaveBeenCalledTimes(2))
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
    expect(link).toHaveBeenCalledWith('p7', 'k', undefined)
  })

  it('makes the project after the name of the model, once, even when linking needs a second press', async () => {
    const createProject = vi.fn(() => Promise.resolve('p9'))
    const link = vi
      .fn<CadClient['link']>()
      .mockRejectedValueOnce(new ApiRequestError('x', 503, 'timeout', {}))
      .mockResolvedValue(undefined)
    draw(
      <CadDoorway
        onProject={vi.fn()}
        office={{ ...NO_OFFICE, canCreateProjects: true }}
        loadProjects={() => Promise.resolve([])}
      />,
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
    window.CadHost = {
      getStatus: () => Promise.resolve(status),
      connect,
      openInBrowser: () => Promise.resolve(null),
    }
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

  it('goes back to what the model shows when Archicad does not answer', async () => {
    const show = vi.fn(() => Promise.reject(new ApiRequestError('x', 503, 'timeout', {})))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ show, shown: () => Promise.resolve({ elements: 2, showing: false, paintedNothing: false, plan: null }) }))
    fireEvent.click(await screen.findByRole('button', { name: 'In Archicad zeigen' }))
    expect(await screen.findByText(/nicht rechtzeitig geantwortet/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'In Archicad zeigen' })).toBeTruthy()
  })

  it('draws the story with the elements marked, and shows one alone on a press though Archicad gave it no name', async () => {
    const box = [[0, 0], [9, 0], [9, 1], [0, 1]] as const
    const wall = { guid: 'g', type: 'Wall', points: box, closed: true }
    const plan = { story: 0, storyName: 'EG', shapes: [{ ...wall, role: 'changed' as const }, { ...wall, guid: 'h', role: 'context' as const }] }
    const shown = vi.fn(() => Promise.resolve({ elements: 1, showing: true, paintedNothing: false, plan }))
    const show = vi.fn((..._: Parameters<CadClient['show']>) => Promise.resolve({ shown: 1, notFound: 0 }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ shown, show }))
    const drawing = await screen.findByRole('group', { name: 'Grundriss EG' })
    expect(drawing.querySelectorAll('[data-tone="changes"]')).toHaveLength(1)
    const [only, ...others] = within(drawing).getAllByRole('checkbox')
    expect(others).toHaveLength(0)
    expect(only).toHaveAccessibleName('Wand')
    fireEvent.click(only)
    await waitFor(() => expect(show.mock.lastCall?.[1]).toMatchObject({ mode: 'highlight', groups: [{ guids: ['g'] }] }))
  })

  it('says where the elements are when showing them lit up nothing the person sees', async () => {
    const plan = { story: 1, storyName: '1. OG', shapes: [{ guid: 'g', type: 'Window', points: [[0, 0], [1, 0]] as const, closed: false, role: 'changed' as const }] }
    const shown = vi.fn(() => Promise.resolve({ elements: 8, showing: false, paintedNothing: true, plan }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ shown }))
    expect(await screen.findByText('8 Elemente, zu finden im Grundriss 1. OG')).toBeTruthy()
  })

  it('is not there for an answer that showed nothing', async () => {
    const shown = vi.fn(() => Promise.resolve({ elements: 0, showing: false, paintedNothing: false, plan: null }))
    draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ shown }))
    await waitFor(() => expect(shown).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
  })
})
