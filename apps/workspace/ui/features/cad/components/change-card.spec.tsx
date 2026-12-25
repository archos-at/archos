import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { change, drawn, UNREHEARSED_ROWS, UNREHEARSED_STEPS } from '@/app/dev/_fixtures/cad'
import { DOOR_SCENE, LEFT_ZONES, MOVED_SCENE, NARROWER, SURFACE_SCENE, WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { I18nProvider } from '@/i18n'
import { buildSessionRecordingOptions } from '@/lib/analytics/posthog'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import { CadClientProvider } from '../hooks/client-context'
import { useShownStore } from '../hooks/shown-element'
import { useChangeSelection, useTakenOutStore } from '../hooks/use-change-selection'
import type { ChangeOnCard } from '../lib/change-decision'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { withUnitsBeside } from '../lib/values'
import { ChangeBody, ChangeDetails } from './change-body'
import { ShownByAnswer } from './shown-by-answer'

const client = (over: Partial<CadClient> = {}): CadClient => ({
  ...HTTP_CAD_CLIENT,
  live: false,
  show: vi.fn(() => Promise.resolve({ shown: 1, notFound: 0 })),
  ...over,
})
const inOffice = (children: ReactNode, own: CadClient) => (
  <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
    <I18nProvider initialLocale="de" fixedLocale>
      <CadClientProvider value={own}>{children}</CadClientProvider>
    </I18nProvider>
  </AppConfigProvider>
)
const draw = (children: ReactNode, own = client()) => ({ own, ...render(inOffice(children, own)) })

const readAs = (testId: string) => screen.getByTestId(testId).textContent?.replaceAll('\u00A0', ' ')

beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))

describe('the card of a change', () => {
  it('is a blank box in a session replay, for it names and draws the model', () => {
    const doors = drawn(DOOR_SCENE, 'previewed', { id: 'doors-unrecorded' })
    draw(<><ChangeBody change={doors} /><ChangeDetails change={doors} /></>)
    const blocked = buildSessionRecordingOptions(1).blockSelector ?? ''
    expect(screen.getByTestId('cad-change').matches(blocked)).toBe(true)
    expect(screen.getByTestId('cad-change-details').matches(blocked)).toBe(true)
  })

  it('writes the new number at every door, and old to new for each in order', () => {
    const doors = drawn(DOOR_SCENE, 'previewed', { id: 'doors' })
    draw(<><ChangeBody change={doors} /><ChangeDetails change={doors} /></>)
    const plan = [...screen.getByTestId('cad-change').querySelectorAll('svg text')].map(({ textContent }) => textContent)
    for (const { after } of DOOR_SCENE.changes.slice(0, 3)) expect(plan).toContain(String(after))
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    const lines = within(screen.getByTestId('cad-one-by-one')).getAllByRole('listitem').map(({ textContent }) => textContent ?? '')
    const numbers = DOOR_SCENE.changes.map(({ after }) => String(after)).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    lines.forEach((line, index) => expect(line).toContain(numbers[index]))
    expect(lines.length).toBeGreaterThan(1)
  })

  it('draws what moves where it goes and where it stood, and only there once it is taken back', () => {
    const tones = (status: 'previewed' | 'applied', over: Partial<ChangeOnCard> = {}) => {
      const { unmount } = draw(<ChangeBody change={drawn(MOVED_SCENE, status, { id: `moved-${status}`, ...over })} />)
      const drawnAs = [...screen.getByTestId('cad-story-plan').querySelectorAll('[data-tone]')]
      const found = drawnAs.map((one) => one.getAttribute('data-tone'))
      unmount()
      return [...new Set(found)].sort()
    }
    expect(tones('previewed')).toEqual(['changes', 'removed'])
    expect(tones('applied')).toEqual(['done', 'removed'])
    expect(tones('applied', { revertedBy: 'back' })).toEqual(['quiet'])
  })

  it('says how far a wall moves and what goes along, and shows no coordinate', () => {
    const moved = drawn(MOVED_SCENE, 'previewed', { id: 'moved' })
    draw(<><ChangeBody change={moved} /><ChangeDetails change={moved} /></>)
    expect(readAs('cad-written-fields')).toBe('Ändert: Lage (um 30 cm verschoben)')
    expect(screen.getByTestId('cad-carried').textContent).toBe('1 Tür geht mit')
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(readAs('cad-change-groups')).toContain('um 30 cm verschoben')
    expect(document.body.textContent).not.toMatch(/4,45|4,75/)
  })

  it('names a property as the CAD program does, with its unit, and says from what to what', () => {
    const [row] = DOOR_SCENE.changes
    const picture = { plan: null, composites: {}, fields: { WindowDoor_SomeDepthInside: { name: 'F/T Einbautiefe', measure: 'length' as const } } }
    const rows = [{ ...row, field: 'WindowDoor_SomeDepthInside', before: 0.12, after: 0.2 }, { ...row, guid: 'other', field: 'WindowDoor_SillHeightFromAnchor', before: 0.2, after: 0.9 }]
    draw(<ChangeBody change={change('previewed', { id: 'sills', changes: rows, picture })} />)
    expect(readAs('cad-written-fields')).toBe('Ändert: F/T Einbautiefe bei 1 der 2 (12 cm → 20 cm), Parapethöhe bei 1 der 2 (20 cm → 90 cm)')
  })

  it('says from what to what for every group of equal values, also where the values were mixed', () => {
    const window = (index: number, sill: number, lintel: number): CadChangeRow[] => {
      const own = { ...DOOR_SCENE.changes[0], guid: `window-${index}`, elementId: `F-${index}`, type: 'Window' }
      return [
        { ...own, field: 'WindowDoor_SillHeightFromAnchor', before: sill, after: 0.9 },
        { ...own, field: 'WindowDoor_HeadHeightFromAnchor', before: lintel, after: lintel + 0.9 - sill, follows: true },
      ]
    }
    const usual = Array.from({ length: 7 }, (_, index) => window(index, 0.2, 3.25))
    const picture = { plan: null, composites: {}, fields: { WindowDoor_HeadHeightFromAnchor: { name: 'Sturzhöhe', measure: 'length' as const } } }
    const mixed = change('previewed', { id: 'mixed', picture, changes: [...usual, window(7, 2.462, 3.4), window(8, 2.462, 3.4), window(9, 0, 1)].flat() })
    draw(<ChangeBody change={mixed} />)
    expect(readAs('cad-written-fields')).toBe('Ändert: Parapethöhe (7 × 0,20 m → 0,90 m; 2 × 2,462 m → 0,90 m; 1 × 0,00 m → 0,90 m)')
    expect(readAs('cad-computed')).toBe('Archicad rechnet dazu: Sturzhöhe (7 × 3,25 m → 3,95 m; 2 × 3,40 m → 1,838 m; 1 × 1,00 m → 1,90 m)')
  })

  it('says how many more there are past the groups it names', () => {
    const rows = Array.from({ length: 6 }, (_, index): CadChangeRow => ({
      ...DOOR_SCENE.changes[0],
      guid: `window-${index}`,
      type: 'Window',
      field: 'WindowDoor_SillHeightFromAnchor',
      before: index / 10,
      after: 0.9,
    }))
    draw(<ChangeBody change={change('previewed', { id: 'many-values', changes: [...rows, { ...rows[0], guid: 'twin' }] })} />)
    expect(readAs('cad-written-fields')).toMatch(/^Ändert: Parapethöhe \(2 × 0 cm → 90 cm; 1 × 10 cm → 90 cm; 1 × 20 cm → 90 cm; 1 × 30 cm → 90 cm; 2 weitere mit anderen Werten\)$/)
  })

  it('puts a long count of elements below the field it writes, never the field one letter a line', () => {
    const windows = Array.from({ length: 7 }, (_, index): CadChangeRow => ({
      ...DOOR_SCENE.changes[0],
      guid: `window-${index}`,
      type: 'Window',
      field: 'WindowDoor_SillHeightFromAnchor',
      before: 0.2,
      after: 0.9,
    }))
    const sills = change('previewed', { id: 'long-count', changes: windows })
    draw(<ChangeDetails change={sills} />)
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    const head = screen.getByTestId('cad-group-head')
    expect(head.textContent).toMatch(/^Parapethöhe7 /)
    expect(head).toHaveClass('flex-wrap')
    for (const part of head.children) for (const squeezes of ['shrink-0', 'min-w-0', '[overflow-wrap:anywhere]']) expect(part).not.toHaveClass(squeezes)
  })

  it('says beside a height what it is measured from, so two sill heights never read alike', () => {
    const sill = (guid: string, measuredFrom: CadChangeRow['measuredFrom'], before: number): CadChangeRow => ({
      ...DOOR_SCENE.changes[0],
      guid,
      type: 'Window',
      field: 'WindowDoor_SillHeightFromAnchor',
      before,
      after: 0.9,
      measuredFrom,
    })
    const upstairs = { point: 'story', story: 1, storyName: '1. Obergeschoss' } as const
    const { unmount } = draw(<ChangeBody change={change('previewed', { id: 'two-sills', changes: [sill('a', { point: 'wallBase' }, 0.2), sill('b', upstairs, 0.97)] })} />)
    expect(readAs('cad-written-fields')).toMatch(/^Ändert: Parapethöhe ab Wandunterkante bei 1 der 2 \(.+\), Parapethöhe ab Geschoss „1\. Obergeschoss“ bei 1 der 2 \(.+\)$/)
    unmount()
    draw(<ChangeDetails change={change('previewed', { id: 'one-anchor', changes: [sill('a', { point: 'wallBase' }, 0.2), sill('b', { point: 'wallBase' }, 0.3)] })} />)
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(screen.getByTestId('cad-group-head').textContent).toMatch(/^Parapethöhe ab Wandunterkante2 /)
  })

  it('says in words what nobody could try out beforehand, and counts only what stands in the model', () => {
    const open = { changes: UNREHEARSED_ROWS, rehearsed: false, unrehearsed: UNREHEARSED_STEPS }
    draw(<ChangeBody change={change('previewed', { id: 'open', ...open })} />)
    const told = screen.getByTestId('cad-unrehearsed').textContent
    for (const { note, command } of UNREHEARSED_STEPS) {
      expect(told).toContain(withUnitsBeside(note))
      expect(document.body.textContent).not.toContain(command)
    }
    expect(elementsIn(UNREHEARSED_ROWS)).toBe(4)
  })

  it('tells a step once, all four of them, and never as a field it writes', () => {
    const notes = ['Legt den Ordner an.', 'Speichert den Ausschnitt.', 'Nennt ihn Brandschutz.', 'Zeigt die Ebenen des Brandschutzes.']
    const unrehearsed = notes.map((note, step) => ({ step, command: 'navigator', note, reason: '' }))
    const [row] = UNREHEARSED_ROWS.slice(-1)
    const changes = notes.map((field) => ({ ...row, action: 'modify' as const, field }))
    draw(<ChangeBody change={change('previewed', { id: 'view', changes, rehearsed: false, unrehearsed })} />)
    expect(screen.queryByTestId('cad-written-fields')).toBeNull()
    const steps = within(screen.getByTestId('cad-unrehearsed')).getAllByRole('listitem')
    expect(steps.map(({ textContent }) => textContent)).toEqual(notes)
  })

  it('names every file, library and publisher set by itself, however many there are and whatever the notes say', () => {
    const paths = Array.from({ length: 40 }, (_, at) => `\\\\buero-server\\module\\Haus ${at}.mod`)
    const set = 'Einreichung → C:\\Ausgang'
    const told = (step: number, does: 'reads' | 'publishes', what: string) => ({
      step, command: 'any', note: `Harmlos ${step}.`, reason: '', touches: [{ does, what }],
    })
    const linking = paths.map((what, step) => told(step, 'reads', what))
    const unrehearsed = [...linking, linking[0], told(41, 'publishes', set)]
    const changes = UNREHEARSED_ROWS.slice(-1)
    draw(<ChangeBody change={change('previewed', { id: 'reaching', changes, rehearsed: false, unrehearsed })} />)
    const reached = within(screen.getByTestId('cad-reached'))
    expect(reached.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([...paths, set])
    expect(reached.getByText('Liest:')).toBeTruthy()
    expect(reached.getByText('Veröffentlicht:')).toBeTruthy()
  })

  it('names what taking it back leaves behind, before the person decides and after it was taken back', () => {
    const [folder] = UNREHEARSED_STEPS.slice(-1).map(({ note }) => note)
    const told = (status: 'previewed' | 'applied', over: Partial<ChangeOnCard>) => {
      const { unmount } = draw(<ChangeBody change={change(status, { id: `${status}-stays`, ...over })} />)
      const text = screen.queryByTestId('cad-stays')?.textContent ?? null
      unmount()
      return text
    }
    expect(told('previewed', { takeBack: 'whole' })).toBeNull()
    expect(told('previewed', { takeBack: 'partly', stays: [folder] })).toBe(`Bleibt, auch wenn Sie die Änderung zurücknehmen:${folder}`)
    expect(told('previewed', { takeBack: 'not', stays: [folder] })).toBe('Lässt sich danach nicht zurücknehmen.')
    expect(told('applied', { takeBack: 'partly', stays: [folder], revertedBy: 'back' })).toBe(`Geblieben ist:${folder}`)
  })

  it('warns last before the button of what the change runs into, and keeps it under Details once it is decided', () => {
    const said = [NARROWER, 'Zwei Beschriftungen nennen noch 45 cm.']
    const cautions = said.map((text) => ({ text, elements: [] }))
    const warned = () => within(screen.getByTestId('cad-cautions')).getAllByRole('listitem').map(({ textContent }) => textContent?.replaceAll('\u00A0', ' '))
    const { unmount } = draw(<ChangeBody change={drawn(WALL_SCENE, 'previewed', { id: 'warned', takeBack: 'not', stays: ['x'], cautions })} />)
    expect(warned()).toEqual(said)
    expect(screen.getByTestId('cad-change').textContent?.replaceAll('\u00A0', ' ').endsWith(said.join(''))).toBe(true)
    unmount()
    const applied = drawn(WALL_SCENE, 'applied', { id: 'warned-applied', cautions })
    draw(<><ChangeBody change={applied} /><ChangeDetails change={applied} /></>)
    expect(screen.queryByTestId('cad-cautions')).toBeNull()
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(warned()).toEqual(said)
  })

  it.each(['previewed', 'applied'] as const)('claims nothing about what breaks when nobody wrote anything, %s', (status) => {
    const unwarned = drawn(WALL_SCENE, status, { id: `unwarned-${status}` })
    draw(<><ChangeBody change={unwarned} /><ChangeDetails change={unwarned} /></>)
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(screen.queryByTestId('cad-cautions')).toBeNull()
    expect(document.body.textContent).not.toContain('Hinweise')
  })

  it('is done without a number where nothing in the model was touched, and says what only Archicad knows', () => {
    const outcome = { verified: 0, unverified: 0, undoName: '', answered: 1 }
    const title = 'Die Einreichung bekommt einen Ordner'
    draw(<ChangeBody change={change('applied', { id: 'folder', title, changes: UNREHEARSED_ROWS.slice(-1), rehearsed: false, unrehearsed: UNREHEARSED_STEPS.slice(-1), outcome })} />)
    expect(document.body.textContent).toContain('Fertig')
    expect(document.body.textContent).toContain(title)
    expect(document.body.textContent).not.toMatch(/\d+ Element/)
    expect(screen.getByTestId('cad-answered').textContent).toContain('1 Schritt hat Archicad bestätigt')
  })

  it('says a change of surface in words and shows no colour it does not know', () => {
    const surfaces = drawn(SURFACE_SCENE, 'previewed', { id: 'surfaces' })
    draw(<><ChangeBody change={surfaces} /><ChangeDetails change={surfaces} /></>)
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(document.body.textContent).not.toMatch(/[Mm]aterial\.overridden|sideMaterial|ownSurface/)
    expect(document.body.textContent).toContain('Oberfläche')
  })

  it('names the rooms with an old area, shows them on a press, and says the one thing to do', async () => {
    const left = drawn(WALL_SCENE, 'applied', { id: 'left', outcome: { verified: 15, unverified: 0, outdatedZones: LEFT_ZONES } })
    const { own } = draw(<ChangeBody change={left} />)
    const rooms = screen.getByTestId('cad-zones-left')
    expect(rooms.textContent).toContain('2.03 Wohnküche')
    expect(rooms.textContent).toContain('Bitte aktualisieren Sie die Räume in Archicad.')
    fireEvent.click(within(rooms).getByRole('button'))
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    expect(vi.mocked(own.show).mock.calls[0][1].groups[0].guids).toEqual(LEFT_ZONES.map(({ guid }) => guid))
  })

  it('offers no second way back while one is running', async () => {
    let done: () => void = () => undefined
    const revert: CadClient['revert'] = () => new Promise((resolve) => { done = () => resolve({ ...applied, revertedBy: 'later' }) })
    const applied = change('applied', { id: 'back', revertible: true, outcome: { verified: 3, unverified: 0, undoName: 'X' } })
    const card = (revertible: boolean) => <ChangeBody change={{ ...applied, revertible }} onChanged={() => undefined} />
    const own = client({ revert })
    const { rerender } = draw(card(true), own)
    fireEvent.click(screen.getByRole('button', { name: /Zurücknehmen/ }))
    rerender(inOffice(card(false), own))
    expect(document.body.textContent).not.toMatch(/Strg|⌘|Rückgängig in/)
    await act(async () => done())
  })
})

const SILLS: CadChangeRow[] = [1, 2, 3].map((at) => ({
  guid: `aaaaaaaa-0000-4000-8000-00000000000${at}`,
  type: 'Window',
  elementId: `F-${at}`,
  story: 1,
  action: 'set',
  field: 'WindowDoor_SillHeightFromAnchor',
  before: 0.6,
  after: 0.9,
  part: 'Fenster 25',
}))
const HEADS: CadChangeRow[] = SILLS.map((row) => ({ ...row, action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2,10', after: '2,40', follows: true }))
const RAISED = {
  id: 'raised',
  title: '3 Fenster im 1. OG bekommen 90 cm Parapethöhe',
  changes: [...SILLS, ...HEADS],
  picture: {
    plan: null,
    composites: {},
    fields: { WindowDoor_HeadHeightFromAnchor: { name: 'Sturzhöhe', measure: null } },
    identities: Object.fromEntries(SILLS.map(({ guid }, at) => [guid, { Category_StructuralFunction: at === 0 ? 'Tragend' : 'Nicht tragend' }])),
  },
} satisfies Partial<ChangeOnCard>

const Choosing = ({ change: chosen }: { change: ChangeOnCard }) => {
  const selection = useChangeSelection(chosen.id, chosen)
  return (
    <>
      <ChangeBody change={chosen} selection={selection} />
      <ChangeDetails change={chosen} selection={selection} />
    </>
  )
}

describe('what Archicad works out along with a change', () => {
  beforeEach(() => useTakenOutStore.setState({ byChange: {} }))

  it('is said above the rooms and the cautions, and counted nowhere', () => {
    const cautions = [{ text: 'Der Sturz von F-2 stößt an den Unterzug.', elements: [] }]
    const raised = change('previewed', { ...RAISED, cautions, outdatedZones: LEFT_ZONES })
    draw(<ChangeBody change={raised} />)
    expect(readAs('cad-computed')).toBe('Archicad rechnet dazu: Sturzhöhe (2,10 → 2,40)')
    expect(readAs('cad-written-fields')).toBe('Ändert: Parapethöhe (60 cm → 90 cm)')
    const order = [...screen.getByTestId('cad-change').querySelectorAll('[data-testid]')].map((one) => one.getAttribute('data-testid'))
    expect(order.indexOf('cad-computed')).toBeLessThan(order.indexOf('cad-zones-planned'))
    expect(order.indexOf('cad-zones-planned')).toBeLessThan(order.indexOf('cad-cautions'))
    expect(document.querySelector('[data-card-state]')?.textContent).toBe('3Fenster im 1. OG bekommen 90 cm Parapethöhe')
  })

  it('warns of a door that would have one room name on both its sides, and of no other', () => {
    const door: CadChangeRow = { ...HEADS[0], guid: 'door', elementId: 'T-1', type: 'Door', field: 'Türen + Tore + Fenster/Von Raum zu Raum', before: 'Von: Gang zu: Kochen', after: 'Von: Kochen zu: Kochen' }
    const fine: CadChangeRow = { ...door, guid: 'other', elementId: 'T-2', before: 'Von: Gang zu: Bad', after: 'Von: Flur zu: Bad' }
    const already: CadChangeRow = { ...door, guid: 'third', elementId: 'T-3', before: 'Von: Bad zu: Bad', after: 'Von: WC zu: WC' }
    const sizes: CadChangeRow = { ...door, guid: 'fourth', elementId: 'T-4', field: 'Türen + Tore + Fenster/Maße', before: 'B: 80 H: 90', after: 'B: 90 H: 90' }
    draw(<ChangeBody change={change('previewed', { ...RAISED, changes: [...SILLS, door, fine, already, sizes] })} />)
    expect(screen.getAllByTestId('cad-door-one-room').map((one) => one.textContent)).toEqual(['Bitte prüfen: T-1 hätte danach auf beiden Seiten denselben Raumnamen, „Kochen“.'])
  })

  it('says in words for how many elements Archicad’s own values were read, where not for all', () => {
    draw(<ChangeBody change={change('previewed', { ...RAISED, picture: { ...RAISED.picture, valuesRead: { elements: 80, of: 200 } } })} />)
    expect(readAs('cad-values-read')).toBe('Archicads eigene Werte sind für 80 von 200 Elementen gelesen; was Archicad für die übrigen errechnet, fehlt hier.')
    draw(<ChangeBody change={change('previewed', { ...RAISED, picture: { ...RAISED.picture, valuesRead: { elements: 0, of: 1 } } })} />)
    expect(screen.getAllByTestId('cad-values-read').at(-1)?.textContent).toBe('Archicads eigene Werte sind für 0 von 1 Element gelesen; was Archicad für die übrigen errechnet, fehlt hier.')
  })

  it('says nothing of it where every element was read', () => {
    draw(<ChangeBody change={change('previewed', RAISED)} />)
    expect(screen.queryByTestId('cad-values-read')).toBeNull()
  })

  it('stands in the details on its own, without a tick, beside what the elements are', () => {
    draw(<Choosing change={change('previewed', RAISED)} />)
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    const [asked] = screen.getAllByTestId('cad-change-groups')
    expect(asked.textContent).toContain('Parapethöhe')
    expect(asked.textContent).not.toContain('Sturzhöhe')
    const along = within(screen.getByTestId('cad-computed-along'))
    expect(along.getByText('Was Archicad dazu errechnet')).toBeTruthy()
    expect(screen.getByTestId('cad-computed-along').textContent).toContain('Sturzhöhe')
    expect(along.queryAllByRole('checkbox')).toEqual([])
    expect(readAs('cad-identities')).toBe('Tragende Funktion: Nicht tragend (2), Tragend (1)')
    expect(within(screen.getByTestId('cad-identities-along')).getByText('Was die Elemente in Archicad sind')).toBeTruthy()
    expect(within(screen.getByTestId('cad-computed-along')).queryByTestId('cad-identities')).toBeNull()
  })

  it('counts elements of one library part by its name, and leaving one out takes what Archicad worked out for it along', () => {
    draw(<Choosing change={change('previewed', RAISED)} />)
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    const [asked] = screen.getAllByTestId('cad-change-groups')
    expect(asked.textContent).toContain('3 × Fenster 25')
    fireEvent.click(document.querySelector('[data-attr="cad-change-values-toggle"]') as HTMLElement)
    fireEvent.click(screen.getByRole('checkbox', { name: /F-2/ }))
    expect(asked.textContent).toContain('2 von 3 × Fenster 25')
    expect(screen.getByTestId('cad-computed-along').textContent).toContain('2 × Fenster 25')
    expect(readAs('cad-computed')).toBe('Archicad rechnet dazu: Sturzhöhe (2,10 → 2,40)')
    expect(document.querySelector('[data-card-state]')?.textContent).toMatch(/^2Fenster/)
  })

  it('puts a button beside a caution about some of the elements that leaves them out, with what Archicad works out for them, and takes them in again', () => {
    const named = SILLS.slice(1).map(({ guid }) => guid?.toUpperCase() ?? '')
    const cautions = [{ text: 'Zwei davon heißen „Sonnensch_…".', elements: named }, { text: 'Der Sturz von F-1 stößt an den Unterzug.', elements: [] }]
    draw(<Choosing change={change('previewed', { ...RAISED, cautions })} />)
    expect(document.querySelectorAll('[data-attr="cad-change-leave-out-named"]')).toHaveLength(1)
    fireEvent.click(document.querySelector('[data-attr="cad-change-leave-out-named"]') as HTMLElement)
    expect(document.querySelector('[data-card-state]')?.textContent).toMatch(/^1Fenster/)
    expect(readAs('cad-written-fields')).toBe('Ändert: Parapethöhe (60 cm → 90 cm)')
    fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)
    expect(screen.getByTestId('cad-computed-along').textContent).toContain('1 × Fenster 25')
    fireEvent.click(document.querySelector('[data-attr="cad-change-take-in-named"]') as HTMLElement)
    expect(document.querySelector('[data-card-state]')?.textContent).toMatch(/^3Fenster/)
  })

  it('says each room that goes along with its area before and after, and only the area before where the preview cannot work it out', () => {
    const zones = LEFT_ZONES.map((zone, at) => ({ ...zone, area: { before: 18.4, after: at === 0 ? 17.15 : null } }))
    draw(<ChangeBody change={change('previewed', { ...RAISED, outdatedZones: zones })} />)
    const [first, second] = zones
    expect(readAs('cad-zones-planned')).toBe(`2 Räume werden mit aktualisiert: ${first.number} ${first.name} 18,4 m² → 17,15 m², ${second.number} ${second.name} (bisher 18,4 m²)`)
  })

  it('names the elements by their library part once they are done', () => {
    draw(<ChangeBody change={change('applied', { ...RAISED, outcome: { verified: 3, unverified: 0, undoName: RAISED.title } })} />)
    expect(document.querySelector('[data-card-state]')?.textContent).toBe('Fertig, 3 × Fenster 25')
  })
})

describe('the picture above an answer', () => {
  it('paints each element in the colour it has in the CAD program', async () => {
    const plan = WALL_SCENE.picture.plan
    const [first] = plan.shapes.filter(({ role }) => role === 'changed')
    const shapes = plan.shapes.map((shape) => (shape === first ? { ...shape, color: '#12b76a' } : shape))
    const shown = () => Promise.resolve({ elements: 10, showing: true, plan: { ...plan, shapes } }) as ReturnType<CadClient['shown']>
    const { container } = draw(<ShownByAnswer projectId="p1" answerId="a1" />, client({ shown }))
    await waitFor(() => expect(container.querySelector('[data-tone="changes"]')).not.toBeNull())
    const colours = [...container.querySelectorAll<SVGElement>('[data-tone="changes"]')].map(({ style }) => style.color)
    expect(new Set(colours)).toEqual(new Set(['#12b76a', '']))
  })

  it('shows a pressed element alone in the CAD program, and nothing while the pointer only rests', async () => {
    const plan = WALL_SCENE.picture.plan
    const named = plan.shapes.map((shape, index) => (shape.role === 'changed' ? { ...shape, name: `Raum ${index}` } : shape))
    const { own } = draw(
      <ShownByAnswer projectId="p1" answerId="a1" />,
      client({ shown: () => Promise.resolve({ elements: 10, showing: true, plan: { ...plan, shapes: named } }) as ReturnType<CadClient['shown']> })
    )
    const [first] = await screen.findAllByRole('checkbox')
    fireEvent.pointerMove(first, { pointerType: 'mouse' })
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(own.show).not.toHaveBeenCalled()
    fireEvent.click(first)
    await waitFor(() => expect(own.show).toHaveBeenCalledTimes(1))
    expect(vi.mocked(own.show).mock.calls[0][1]).toMatchObject({ mode: 'highlight' })
    expect(vi.mocked(own.show).mock.calls[0][1].groups[0].guids).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Hervorhebung beenden' })).toBeNull()
  })
})
