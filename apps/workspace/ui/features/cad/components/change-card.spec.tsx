import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { change, drawn, REACHING_ROWS, REACHING_STEPS, UNREHEARSED_ROWS, UNREHEARSED_STEPS } from '@/app/dev/_fixtures/cad'
import { DOOR_SCENE, LEFT_ZONES, NARROWER, WALL_SCENE } from '@/app/dev/_fixtures/cad-plan'
import { I18nProvider } from '@/i18n'
import { buildSessionRecordingOptions } from '@/lib/analytics/posthog'
import { elementsIn } from '@/lib/cad/change-selection'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { CadClientProvider } from '../hooks/client-context'
import { useShownStore } from '../hooks/shown-element'
import type { ChangeOnCard } from '../lib/change-decision'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'
import { keptTogether } from '../lib/values'
import { ChangeBody, ChangeDetails } from './change-body'
import { hasPicture } from './change-picture'

const client = (over: Partial<CadClient> = {}): CadClient => ({
  ...HTTP_CAD_CLIENT,
  live: false,
  show: vi.fn(() => Promise.resolve({ shown: 1, notFound: 0 })),
  ...over,
})
const inOffice = (children: ReactNode, own: CadClient) => (
  <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
    <I18nProvider initialLocale="de">
      <CadClientProvider value={own}>{children}</CadClientProvider>
    </I18nProvider>
  </AppConfigProvider>
)
const draw = (children: ReactNode, own = client()) => ({ own, ...render(inOffice(children, own)) })
const follows = (first: Node, then: Node) => Boolean(first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING)
const openDetails = () => fireEvent.click(document.querySelector('[data-attr="cad-change-details"]') as HTMLElement)

beforeEach(() => useShownStore.setState({ key: null, state: 'shown', problem: null, focus: null }))

describe('the card of a change', () => {
  it('is a blank box in a session replay, for it names and draws the model', () => {
    const doors = drawn(DOOR_SCENE, 'previewed', { id: 'doors-unrecorded' })
    draw(<><ChangeBody change={doors} /><ChangeDetails change={doors} /></>)
    const blocked = buildSessionRecordingOptions(1).blockSelector ?? ''
    expect(screen.getByTestId('cad-change').matches(blocked)).toBe(true)
    expect(screen.getByTestId('cad-change-details').matches(blocked)).toBe(true)
  })

  it('says in words what nobody could try out beforehand, never the command', () => {
    draw(<ChangeBody change={change('previewed', { id: 'open', changes: UNREHEARSED_ROWS, rehearsed: false, unrehearsed: UNREHEARSED_STEPS })} />)
    const told = screen.getByTestId('cad-unrehearsed').textContent
    for (const { note, command } of UNREHEARSED_STEPS) {
      expect(told).toContain(keptTogether(note))
      expect(document.body.textContent).not.toContain(command)
    }
  })

  it('names every file, library and publisher set it reaches, however many there are and whatever the notes say', () => {
    const paths = Array.from({ length: 40 }, (_, at) => `\\\\buero-server\\module\\Haus ${at}.mod`)
    const set = 'Einreichung → C:\\Ausgang'
    const told = (step: number, does: 'reads' | 'publishes', what: string) => ({ step, command: 'any', note: `Harmlos ${step}.`, reason: '', touches: [{ does, what }] })
    const linking = paths.map((what, step) => told(step, 'reads', what))
    const unrehearsed = [...linking, linking[0], told(41, 'publishes', set)]
    draw(<ChangeBody change={change('previewed', { id: 'reaching', changes: UNREHEARSED_ROWS.slice(-1), rehearsed: false, unrehearsed })} />)
    const reached = within(screen.getByTestId('cad-reached'))
    expect(reached.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([...paths, set])
  })

  it('says of a file that is there that it is replaced, and not that a new one is written', () => {
    const file = 'C:\\Austausch\\Lindengasse 12.ifc'
    const unrehearsed = [{ step: 0, command: 'any', note: 'Der Stand für die Statik.', reason: '', touches: [{ does: 'replaces' as const, what: file }] }]
    draw(<ChangeBody change={change('previewed', { id: 'replacing', changes: UNREHEARSED_ROWS.slice(-1), rehearsed: false, unrehearsed, takeBack: 'not', stays: ['Die Datei'] })} />)
    expect(screen.getByTestId('cad-steps').textContent).toBe(`Der Stand für die Statik.Ersetzt diese Datei, falls es sie schon gibt:${file}`)
    expect(screen.getByTestId('cad-stays').textContent).toBe('Lässt sich danach nicht zurücknehmen.')
  })

  it('tells each step with the places it reaches, once, and still after the steps ran, without those that did not', () => {
    const steps = REACHING_STEPS.map((step) => ({ changes: REACHING_ROWS, rehearsed: false, unrehearsed: [step, ...REACHING_STEPS], takeBack: 'not' as const }))[2]
    const told = () => within(screen.getByTestId('cad-steps')).getAllByRole('listitem').map(({ textContent }) => textContent ?? '')
    const { unmount } = draw(<ChangeBody change={change('previewed', { id: 'steps', ...steps })} />)
    expect(told()).toHaveLength(REACHING_STEPS.length)
    for (const { note, touches = [] } of REACHING_STEPS)
      expect(told().find((one) => one.includes(keptTogether(note ?? '')))).toContain(touches[0].what)
    unmount()
    const running = draw(<ChangeBody change={change('applying', { id: 'steps-run', ...steps })} />)
    expect(told()).toHaveLength(REACHING_STEPS.length)
    running.unmount()
    const [missed, ...ran] = REACHING_STEPS
    const outcome = { verified: 0, unverified: 1, undoName: 'any', answered: 3, missed: [{ guid: null, field: null, message: '', note: missed.note }] }
    draw(<ChangeBody change={change('applied', { id: 'steps-ran', ...steps, outcome })} />)
    expect(told()).toHaveLength(ran.length)
    expect(told().join()).toContain('Veröffentlicht:')
    expect(told().join()).not.toContain(missed.touches?.[0].what)
    expect(screen.queryByText(/Rückgängig in Archicad/)).toBeNull()
  })

  it('keeps every step and place readable after the change ran, however many they are, and steps that reach no file', () => {
    const many = Array.from({ length: 9 }, (_, step) => ({ step, command: 'any', note: `Schritt ${step}.`, reason: '', touches: [{ does: 'writes' as const, what: `C:\\Ausgang\\${step}.pdf` }] }))
    const ran = (id: string, unrehearsed: ChangeOnCard['unrehearsed']) =>
      draw(<ChangeBody change={change('applied', { id, changes: UNREHEARSED_ROWS.slice(-1), rehearsed: false, unrehearsed, outcome: { verified: 0, unverified: 0, undoName: '' } })} />)
    const { unmount } = ran('many-ran', many)
    for (const { touches } of many) expect(screen.getByTestId('cad-steps').textContent).toContain(touches[0].what)
    unmount()
    ran('fileless-ran', UNREHEARSED_STEPS)
    for (const { note } of UNREHEARSED_STEPS) expect(screen.getByTestId('cad-steps').textContent).toContain(keptTogether(note))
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

  it('names a step that stays only once, where the card already tells it', () => {
    const [folder] = UNREHEARSED_STEPS.slice(-1).map(({ note }) => note)
    draw(<ChangeBody change={change('previewed', { id: 'stays-once', changes: UNREHEARSED_ROWS, rehearsed: false, unrehearsed: UNREHEARSED_STEPS, takeBack: 'partly', stays: [folder, 'Ein Plan bleibt.'] })} />)
    expect(screen.getAllByText((_, element) => element?.tagName === 'LI' && element.textContent?.includes(keptTogether(folder)) === true)).toHaveLength(1)
    expect(screen.getByTestId('cad-step-stays').closest('li')?.textContent).toContain(keptTogether(folder))
    expect(screen.getByTestId('cad-stays').textContent).toBe('Bleibt, auch wenn Sie die Änderung zurücknehmen:Ein Plan bleibt.')
  })

  it('says before the button what is not in the change, and leaves it to Details once it is decided', () => {
    const proposed = drawn(WALL_SCENE, 'previewed', { id: 'scope' })
    const { unmount } = draw(<><ChangeBody change={proposed} /><ChangeDetails change={proposed} /></>)
    expect(screen.getByTestId('cad-left-out').textContent).toContain('3 Wände im Dachgeschoss')
    expect(follows(screen.getByTestId('cad-left-out'), screen.getByTestId('cad-story-picture'))).toBe(true)
    openDetails()
    expect(screen.getAllByTestId('cad-left-out')).toHaveLength(1)
    unmount()
    draw(<ChangeBody change={drawn(WALL_SCENE, 'applied', { id: 'scope-applied' })} />)
    expect(screen.queryByTestId('cad-left-out')).toBeNull()
  })

  it('names whose judgment a caution is, apart from what was measured', () => {
    draw(<ChangeBody change={drawn(WALL_SCENE, 'previewed', { id: 'judged', cautions: [{ text: NARROWER, elements: [] }] })} />)
    expect(screen.getByRole('list', { name: /^Einschätzung von (?!.*productName)\S/u }).textContent).toBe(keptTogether(NARROWER))
  })

  it('warns before the drawing of what the change runs into, and keeps it under Details once it is decided', () => {
    const said = [NARROWER, 'Zwei Beschriftungen nennen noch 45 cm.']
    const cautions = said.map((text) => ({ text, elements: [] }))
    const warned = () => within(screen.getByTestId('cad-cautions')).getAllByRole('listitem').map(({ textContent }) => textContent?.replaceAll('\u00A0', ' '))
    const { unmount } = draw(<ChangeBody change={drawn(WALL_SCENE, 'previewed', { id: 'warned', takeBack: 'not', stays: ['x'], cautions })} />)
    expect(warned()).toEqual(said)
    expect(follows(screen.getByTestId('cad-cautions'), screen.getByTestId('cad-story-picture'))).toBe(true)
    unmount()
    const applied = drawn(WALL_SCENE, 'applied', { id: 'warned-applied', cautions })
    draw(<><ChangeBody change={applied} /><ChangeDetails change={applied} /></>)
    expect(screen.queryByTestId('cad-cautions')).toBeNull()
    openDetails()
    expect(warned()).toEqual(said)
  })

  it('says above its drawing what a settled change was about, without a number the person has changed', () => {
    const title = '15 Außenwände bekommen AW 38'
    const { unmount } = draw(<ChangeBody change={drawn(WALL_SCENE, 'applied', { id: 'about', title })} />)
    expect(follows(screen.getByText('Freigegeben: Außenwände bekommen AW 38'), screen.getByTestId('cad-story-picture'))).toBe(true)
    unmount()
    const applied = drawn(WALL_SCENE, 'applied', { id: 'about-fewer' })
    const before = elementsIn(applied.changes) + 1
    draw(<ChangeBody change={{ ...applied, title: `${before} Außenwände bekommen AW 38`, leftOutByPerson: ['x'] }} />)
    expect(screen.getByText('Freigegeben: Außenwände bekommen AW 38')).toBeTruthy()
  })

  it('has a drawing without a plan as soon as the elements still ticked all become one and the same', () => {
    const walls = drawn(WALL_SCENE, 'previewed', { id: 'two-targets' })
    const composites = walls.picture?.composites ?? {}
    const known = Object.keys(composites)
    const target = walls.changes.find(({ after }) => known.includes(String(after)))
    const other = known.find((name) => name !== target?.after)
    if (!target || !other || !walls.picture) throw new Error('the scene needs two composites')
    const both = { ...walls, picture: { ...walls.picture, plan: null }, changes: [target, { ...target, guid: 'other', after: other }] }
    expect(hasPicture(both)).toBe(false)
    expect(hasPicture(both, [target])).toBe(true)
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

  it('fades in what a later state brings, not what the card already said when it was first shown', () => {
    const card = (status: 'applying' | 'refused', id: string) => <ChangeBody change={change(status, { id })} onAsk={() => undefined} />
    const again = () => document.querySelector('[data-attr="cad-change-propose-again"]')
    const own = client()
    const { unmount } = draw(card('refused', 'seen'), own)
    expect(again()?.classList.contains('arrives')).toBe(false)
    unmount()
    const { rerender } = draw(card('applying', 'watched'), own)
    rerender(inOffice(card('refused', 'watched'), own))
    expect(again()?.classList.contains('arrives')).toBe(true)
  })
})

it('names the rooms whose areas change before the picture, where they are seen without scrolling', () => {
  const outdatedZones = LEFT_ZONES.map((zone) => ({ ...zone, area: { before: 18.4, after: 17.9 } }))
  draw(<ChangeBody change={drawn(WALL_SCENE, 'previewed', { id: 'rooms-first', outdatedZones })} />)
  const rooms = screen.getByTestId('cad-zones-planned')
  expect(rooms.textContent).toContain('2.03 Wohnküche')
  expect(follows(rooms, document.querySelector('svg[data-card-look]') as Element)).toBe(true)
})
