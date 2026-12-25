import { describe, expect, it } from 'vitest'
import type { CadChangeRow, CadConnectionView, CadModelView } from '@/lib/cad/wire'
import { ApiRequestError } from '@/adapters/api/api-error'
import { canTakeOut, keptRows } from './change-decision'
import { commonAction, commonest, commonPart, groupChanges, guidsOf, typeOfGroup, tableLines, visibleLines, writtenRows } from './change-table'
import { problemOf } from './client'
import { readHostStatus, type HostState, type HostStatus } from './host'
import { rankProjects } from './project-match'
import { noticeOf, stationOf, type Circumstances } from './station'
import { formatPair, withUnitsBeside } from './values'

const row = (over: Partial<CadChangeRow>): CadChangeRow => ({
  guid: 'g',
  type: 'Wall',
  elementId: 'IW-1',
  story: 0,
  action: 'set',
  field: 'Feuerwiderstand',
  before: null,
  after: 'EI 90',
  ...over,
})
const words = { yes: 'ja', no: 'nein', empty: 'leer' }

describe('the change table', () => {
  it('puts deletions first and orders elements by story, then by the number in their id', () => {
    const groups = groupChanges([
      row({ elementId: 'IW-10' }),
      row({ elementId: 'IW-2', story: 1 }),
      row({ elementId: 'IW-9' }),
      row({ action: 'delete', field: null, elementId: 'M-1' }),
    ])
    expect(groups.map((group) => group.action)).toEqual(['delete', 'set'])
    expect(groups[1].rows.map((each) => each.elementId)).toEqual(['IW-9', 'IW-10', 'IW-2'])
  })

  it('names the commonest values of a group and counts the rest', () => {
    expect(commonest(['EI 60', 'leer', 'EI 60'])).toEqual({ named: ['EI 60', 'leer'], more: 0 })
    expect(commonest(['a', 'b', 'c', 'c'])).toEqual({ named: ['c', 'a'], more: 1 })
  })

  it('names the type of a group only when every element has it, and shows an element once', () => {
    const [walls] = groupChanges([row({}), row({ guid: 'h' }), row({ guid: 'h' })])
    expect(typeOfGroup(walls)).toBe('Wall')
    expect(guidsOf(walls.rows)).toEqual([row({}).guid, 'h'])
    const [mixed] = groupChanges([row({}), row({ guid: 'h', type: 'Door' })])
    expect(typeOfGroup(mixed)).toBeNull()
  })

  it('keeps elements of different library parts in groups of their own, each named by its part', () => {
    const windows = groupChanges([
      row({ type: 'Window', part: 'Fenster 25' }),
      row({ guid: 'h', type: 'Window', part: 'Fenster 25' }),
      row({ guid: 'i', type: 'Window', part: 'Fixverglasung 25' }),
    ])
    expect(windows.map(({ rows }) => [commonPart(rows), rows.length])).toEqual([['Fenster 25', 2], ['Fixverglasung 25', 1]])
    expect(commonPart([row({ part: 'Fenster 25' }), row({ guid: 'h' })])).toBeNull()
  })

  it('never offers to leave out what Archicad works out along with the change, nor writes it, and lets it go with its element', () => {
    const head = row({ action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2,10', after: '2,40', follows: true })
    expect(canTakeOut(head)).toBe(false)
    expect(canTakeOut(row({}))).toBe(true)
    expect(writtenRows([row({}), head])).toEqual([row({})])
    expect(keptRows([row({}), head, row({ guid: 'h' })], new Set(['g']))).toEqual([row({ guid: 'h' })])
  })

  it('names one action only when nothing else happens beside it', () => {
    expect(commonAction([row({ action: 'set' }), row({ action: 'modify' })])).toBe('modify')
    expect(commonAction([row({ action: 'create' }), row({ action: 'modify' })])).toBeNull()
  })

  it('draws only what is near the window, for thousands of rows', () => {
    const lines = tableLines(
      groupChanges(
        Array.from({ length: 5000 }, (_, index) =>
          row({ guid: `g${index}`, elementId: `IW-${index}` })
        )
      )
    )
    const range = visibleLines(
      lines.map(() => 48),
      48 * 1000,
      384
    )
    expect(range.first).toBe(994)
    expect(range.last - range.first).toBeLessThan(24)
    expect(range.height).toBe(48 * 5001)
  })
})

describe('values', () => {
  it('keeps a number and its unit on one line, and leaves other words alone', () => {
    expect(withUnitsBeside('Es bleiben 1,13 m, 12 m² und 5 cm.')).toBe('Es bleiben 1,13\u00A0m, 12\u00A0m² und 5\u00A0cm.')
    expect(withUnitsBeside('Vor 2 Mauern und 3 möblierten Zimmern')).toBe('Vor 2 Mauern und 3 möblierten Zimmern')
  })

  it('never prints two different numbers alike', () => {
    expect(formatPair(2.50001, 2.50002, 'de', words)).toEqual({
      before: '2,50001',
      after: '2,50002',
    })
    expect(formatPair(0.8, 0.9, 'de', words)).toEqual({ before: '0,8', after: '0,9' })
  })

  it('keeps to one unit where another element of the change needs metres', () => {
    const sized = { ...words, measure: () => 'length' as const }
    expect(formatPair(0.2, 0.9, 'de', sized, 'sill').after).toBe('90\u00A0cm')
    expect(formatPair(0.2, 0.9, 'de', sized, 'sill', 1.15)).toEqual({ before: '0,20\u00A0m', after: '0,90\u00A0m' })
  })

  it('says yes, no and empty in words', () => {
    expect(formatPair(null, true, 'de', words)).toEqual({ before: 'leer', after: 'ja' })
    expect(formatPair(false, ['A', 'B'], 'de', words)).toEqual({ before: 'nein', after: 'A, B' })
  })
})

describe('where the person stands', () => {
  const model = (over: Partial<CadModelView>): CadModelView => ({
    deviceId: 'd',
    instanceId: 'i',
    deviceName: null,
    projectKey: 'k',
    projectName: 'A',
    projectKind: 'solo',
    cadVersion: '28',
    warning: null,
    selection: null,
    highlighted: false,
    linkedProjectId: null,
    linkedProjectName: null,
    linkedModelId: null,
    shares: true,
    ...over,
  })
  const device = {
    id: 'd',
    name: 'PC',
    model: null,
    platform: null,
    connectorVersion: null, version: null,
    connectedAt: '2026-01-01',
    lastSeenAt: null,
    live: true,
    problems: [],
  }
  const connection = (over: Partial<CadConnectionView>): CadConnectionView => ({
    sharesModels: true, officeReports: 'on', installers: [],
    devices: [device],
    models: [],
    ...over,
  })
  const around = (over: Partial<Circumstances> = {}): Circumstances => ({
    host: null,
    problem: null,
    online: true,
    signedOut: false,
    office: 'Berger',
    picked: null,
    patience: 'fresh',
    ...over,
  })
  const host = (state: HostState, over: Partial<HostStatus> = {}): HostStatus => ({
    state,
    organizationName: 'Berger',
    openProject: null,
    reason: null,
    telemetry: 'on',
    ...over,
  })
  const two = [
    model({ linkedProjectId: 'p' }),
    model({ instanceId: 'j', projectName: 'Haus B.pln', linkedProjectId: 'q' }),
  ]
  const kind = (over: Partial<CadConnectionView>, circumstances?: Partial<Circumstances>) =>
    stationOf(connection(over), around(circumstances)).kind

  it('follows the project open in this very program, however the file is spelled', () => {
    const open = around({ host: host('connected', { openProject: 'haus_b' }) })
    expect(stationOf(connection({ models: two }), open)).toMatchObject({ kind: 'linked', projectId: 'q' })
  })
  it('asks instead of guessing when several models could be meant, and then keeps to the answer', () => {
    expect(kind({ models: two })).toBe('several')
    expect(stationOf(connection({ models: two }), around({ picked: 'j' }))).toMatchObject({ projectId: 'q' })
    const sameProject = two.map((one) => ({ ...one, linkedProjectId: 'p' }))
    expect(stationOf(connection({ models: sameProject }), around())).toMatchObject({ projectId: 'p' })
  })
  it('waits for a project just opened, and never takes another one for it', () => {
    const opened = host('connected', { openProject: 'Umbau' })
    const models = [two[0]]
    expect(kind({ models }, { host: opened })).toBe('connecting')
    expect(kind({ models }, { host: opened, patience: 'waiting' })).toBe('several')
  })
  it('says that the program waits for the person while it asks them, however long that takes', () => {
    expect(kind({ devices: [] }, { host: host('asking') })).toBe('asking')
    expect(kind({ models: [two[0]] }, { host: host('asking'), patience: 'over' })).toBe('asking')
    expect(stationOf(null, around({ host: host('asking') })).kind).toBe('asking')
  })
  it('asks to connect this machine even while another one is connected', () => {
    expect(kind({ models: [two[0]] }, { host: host('not-connected') })).toBe('not-connected')
  })
  it('names the other office a program is connected to, before any model of this one', () => {
    const elsewhere = host('connected', { organizationName: 'Atelier Nord' })
    expect(stationOf(connection({ models: [two[0]] }), around({ host: elsewhere }))).toMatchObject({
      kind: 'other-office',
      name: 'Atelier Nord',
    })
    const sameOffice = { host: host('connected'), patience: 'over' } as const
    expect(kind({ devices: [] }, sameOffice)).toBe('other-office')
  })
  it('tells a machine that is off from one with nothing open', () => {
    expect(kind({ devices: [{ ...device, live: false }] })).toBe('away')
    expect(kind({})).toBe('no-model')
    expect(kind({ devices: [] })).toBe('not-connected')
  })
  it.each([
    ['missing_tapir', 'missing'],
    ['outdated_tapir', 'outdated'],
    ['unresponsive', 'blocked'],
    ['unsupported_version', 'unsupported'],
    ['constructor', 'trouble'],
  ])('reads the reason %s of a machine as %s', (reason, expected) => {
    expect(kind({ devices: [{ ...device, problems: [{ reason, message: '' }] }] })).toBe(expected)
    expect(kind({ devices: [] }, { host: host('problem', { reason }) })).toBe(expected)
  })
  it('says what the page itself lacks before anything about the program', () => {
    expect(stationOf(null, around()).kind).toBe('loading')
    expect(stationOf(null, around({ patience: 'over' })).kind).toBe('slow')
    expect(stationOf(null, around({ problem: 'network' })).kind).toBe('unreachable')
    expect(stationOf(null, around({ problem: 'network', online: false })).kind).toBe('offline')
    expect(stationOf(null, around({ problem: 'network', signedOut: true })).kind).toBe('signed-out')
    expect(stationOf(null, around({ problem: 'denied' })).kind).toBe('switched-off')
  })

  describe('beside a chat', () => {
    const notice = (
      over: Partial<CadConnectionView>,
      { status, ...where }: { status?: HostStatus; inside?: boolean; wasOpen?: boolean; projectId?: string | null; toldOfCopying?: ReadonlySet<string> | null }
    ) => {
      const now = connection(over)
      const place = { projectId: 'p', inside: status !== undefined, wasOpen: false, toldOfCopying: new Set<string>(), signInAskedByThePage: false, ...where }
      return noticeOf(stationOf(now, around({ host: status ?? null })), now, place)
    }
    const blocked = { ...device, problems: [{ reason: 'not_answering', message: '', instanceId: 'i' }] }

    it('is quiet while the model of this project is open', () => {
      expect(notice({ models: [two[0]] }, { status: host('connected') })).toBeNull()
    })
    it('names the model that is open instead, linked or not', () => {
      expect(notice({ models: [two[1]] }, { status: host('connected') })).toMatchObject({ kind: 'elsewhere', projectId: 'q' })
      expect(notice({ models: [model({})] }, { status: host('connected') })).toMatchObject({ kind: 'unlinked' })
    })
    it('says that the program waits, only for the model it is about', () => {
      expect(notice({ models: [two[0]], devices: [blocked] }, { status: host('connected') })).toMatchObject({ kind: 'blocked' })
      const about = { ...blocked, problems: [{ ...blocked.problems[0], instanceId: 'x' }] }
      expect(notice({ models: [two[0]], devices: [about] }, { status: host('connected') })).toBeNull()
    })
    it('asks to sign in again inside the program, where a chat would otherwise wait in silence, and leaves it to the page once the page asks', () => {
      const place = { projectId: 'p', wasOpen: true, toldOfCopying: new Set<string>(), signInAskedByThePage: false }
      const now = connection({ models: [two[0]] })
      const signedOut = stationOf(now, around({ host: host('connected'), signedOut: true }))
      expect(noticeOf(signedOut, now, { ...place, inside: true })).toMatchObject({ kind: 'signed-out' })
      expect(noticeOf(signedOut, now, { ...place, inside: true, signInAskedByThePage: true })).toBeNull()
      expect(noticeOf(stationOf(now, around({ signedOut: true })), now, { ...place, inside: false })).toBeNull()
    })
    it('says that the program waits for an answer, beside any chat', () => {
      expect(notice({ models: [two[0]] }, { status: host('asking') })).toMatchObject({ kind: 'asking' })
    })
    it('leaves a browser alone, unless the model it has seen is gone', () => {
      expect(notice({}, {})).toBeNull()
      expect(notice({}, { wasOpen: true })).toEqual({ kind: 'closed' })
      expect(notice({ models: [two[0]] }, { wasOpen: true })).toBeNull()
    })
    it('asks once about a model linked before sharing existed, inside the program and in a browser, unless the office said no', () => {
      const old = { models: [{ ...two[0], shares: null }] }
      expect(notice(old, { status: host('connected') })).toMatchObject({ kind: 'unshared' })
      expect(notice(old, {})).toMatchObject({ kind: 'unshared' })
      expect(notice({ ...old, sharesModels: false }, {})).toBeNull()
      expect(notice({ models: [{ ...two[0], shares: false }] }, {})).toBeNull()
    })
    it('tells once that a model is copied from here, and not before it has read what this computer was told', () => {
      const copied = { models: [{ ...two[0], linkedModelId: 'm1' }] }
      expect(notice(copied, { status: host('connected') })).toMatchObject({ kind: 'copied' })
      expect(notice(copied, { status: host('connected'), toldOfCopying: new Set(['m1']) })).toBeNull()
      expect(notice(copied, { status: host('connected'), toldOfCopying: null })).toBeNull()
      expect(notice({ ...copied, sharesModels: false }, { status: host('connected') })).toBeNull()
      expect(notice({ models: [{ ...two[0], linkedModelId: 'm1', shares: null }] }, {})).toMatchObject({ kind: 'unshared' })
    })
  })
})

describe('small readings', () => {
  it('reads a host status line and refuses anything else', () => {
    expect(readHostStatus('{"type":"status","state":"connected","openProject":""}')).toEqual({
      state: 'connected',
      organizationName: null,
      openProject: '',
      reason: null,
      telemetry: null,
    })
    expect(readHostStatus('{"state":"connected","telemetry":"errors"}')?.telemetry).toBe('errors')
    expect(readHostStatus('{"state":"connected","telemetry":"loud"}')).toMatchObject({ state: 'connected', telemetry: null })
    expect(readHostStatus('{"state":"asking"}')?.state).toBe('asking')
    expect(readHostStatus('{"state":"dancing"}')).toBeNull()
    expect(readHostStatus('nonsense')).toBeNull()
  })
  it('names a problem by its reason, then by its status', () => {
    expect(problemOf(new ApiRequestError('x', 409, 'several_models'))).toBe('several_models')
    expect(problemOf(new ApiRequestError('x', 403, 'feature-disabled'))).toBe('denied')
    expect(problemOf(new TypeError('fetch failed'))).toBe('network')
    for (const reason of ['drift', 'dismissed', 'not_last']) expect(problemOf(new ApiRequestError('x', 409, reason))).toBe(reason)
    expect(problemOf(new ApiRequestError('x', 409, 'toString'))).toBe('unnamed')
  })
  it('suggests a project only when its name clearly fits the model', () => {
    const projects = ['Wohnbau Lindengasse', 'Volksschule Hietzing'].map((name) => ({
      id: name,
      name,
    }))
    expect(rankProjects('Lindengasse_12_Wohnbau.pln', projects, '').likely?.name).toBe(
      'Wohnbau Lindengasse'
    )
    expect(rankProjects('Neubau 3', projects, '').likely).toBeNull()
    expect(rankProjects('x', projects, 'hietz').rest).toHaveLength(1)
  })
})
