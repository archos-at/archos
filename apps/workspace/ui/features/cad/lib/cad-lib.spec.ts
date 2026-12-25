import { describe, expect, it } from 'vitest'
import type { CadChangeRow, CadConnectionView, CadModelView } from '@/lib/cad/wire'
import { canTakeOut, keptRows } from './change-decision'
import { groupChanges, tableLines, visibleLines, writtenRows } from './change-table'
import { readHostStatus, type HostState, type HostStatus } from './host'
import { rankProjects } from './project-match'
import { noticeOf, stationOf, type Circumstances } from './station'
import { formatPair } from './values'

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

describe('the change table', () => {
  it('never offers to leave out what Archicad works out along with the change, nor writes it, and lets it go with its element', () => {
    const head = row({ action: 'modify', field: 'WindowDoor_HeadHeightFromAnchor', before: '2,10', after: '2,40', follows: true })
    expect(canTakeOut(head)).toBe(false)
    expect(canTakeOut(row({}))).toBe(true)
    expect(writtenRows([row({}), head])).toEqual([row({})])
    expect(keptRows([row({}), head, row({ guid: 'h' })], new Set(['g']))).toEqual([row({ guid: 'h' })])
  })

  it('draws only what is near the window, for thousands of rows', () => {
    const lines = tableLines(groupChanges(Array.from({ length: 5000 }, (_, index) => row({ guid: `g${index}`, elementId: `IW-${index}` }))))
    const range = visibleLines(lines.map(() => 48), 48 * 1000, 384)
    expect(range.first).toBe(994)
    expect(range.last - range.first).toBeLessThan(24)
    expect(range.height).toBe(48 * 5001)
  })

  it('never prints two different numbers alike', () => {
    expect(formatPair(2.50001, 2.50002, 'de', { yes: 'ja', no: 'nein', empty: 'leer' })).toEqual({ before: '2,50001', after: '2,50002' })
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
  const device = { id: 'd', name: 'PC', model: null, platform: null, connectorVersion: null, version: null, connectedAt: '2026-01-01', lastSeenAt: null, live: true, problems: [] }
  const connection = (over: Partial<CadConnectionView>): CadConnectionView => ({ sharesModels: true, officeReports: 'on', installers: [], devices: [device], models: [], ...over })
  const around = (over: Partial<Circumstances> = {}): Circumstances => ({ host: null, problem: null, online: true, signedOut: false, office: 'Berger', picked: null, patience: 'fresh', ...over })
  const host = (state: HostState, over: Partial<HostStatus> = {}): HostStatus => ({ state, organizationName: 'Berger', openProject: null, reason: null, telemetry: 'on', ...over })
  const two = [model({ linkedProjectId: 'p' }), model({ instanceId: 'j', projectName: 'Haus B.pln', linkedProjectId: 'q' })]
  const kind = (over: Partial<CadConnectionView>, circumstances?: Partial<Circumstances>) => stationOf(connection(over), around(circumstances)).kind

  it('follows the project open in this very program, however the file is spelled', () => {
    expect(stationOf(connection({ models: two }), around({ host: host('connected', { openProject: 'haus_b' }) }))).toMatchObject({ kind: 'linked', projectId: 'q' })
  })

  it('asks instead of guessing when several models could be meant, and then keeps to the answer', () => {
    expect(kind({ models: two })).toBe('several')
    expect(stationOf(connection({ models: two }), around({ picked: 'j' }))).toMatchObject({ projectId: 'q' })
  })

  it('waits for a project just opened, and never takes another one for it', () => {
    const opened = host('connected', { openProject: 'Umbau' })
    expect(kind({ models: [two[0]] }, { host: opened })).toBe('connecting')
    expect(kind({ models: [two[0]] }, { host: opened, patience: 'waiting' })).toBe('several')
  })

  it('names the other office a program is connected to, before any model of this one', () => {
    expect(stationOf(connection({ models: [two[0]] }), around({ host: host('connected', { organizationName: 'Atelier Nord' }) }))).toMatchObject({ kind: 'other-office', name: 'Atelier Nord' })
  })

  it('reads the reason a machine gives, from the workspace or from the program', () => {
    expect(kind({ devices: [{ ...device, problems: [{ reason: 'outdated_tapir', message: '' }] }] })).toBe('outdated')
    expect(kind({ devices: [] }, { host: host('problem', { reason: 'unresponsive' }) })).toBe('blocked')
  })

  it('says what the page itself lacks before anything about the program', () => {
    expect(stationOf(null, around({ problem: 'network', online: false })).kind).toBe('offline')
    expect(stationOf(null, around({ problem: 'network', signedOut: true })).kind).toBe('signed-out')
    expect(stationOf(null, around({ problem: 'denied' })).kind).toBe('switched-off')
  })

  it('beside a chat, is quiet while the model of this project is open, and names the model open instead', () => {
    const notice = (over: Partial<CadConnectionView>) => {
      const now = connection(over)
      return noticeOf(stationOf(now, around({ host: host('connected') })), now, { projectId: 'p', inside: true, wasOpen: false, toldOfCopying: new Set<string>(), signInAskedByThePage: false })
    }
    expect(notice({ models: [two[0]] })).toBeNull()
    expect(notice({ models: [two[1]] })).toMatchObject({ kind: 'elsewhere', projectId: 'q' })
  })

  it('beside a chat, asks once about a model linked before sharing existed, unless the office said no', () => {
    const notice = (over: Partial<CadConnectionView>) => {
      const now = connection(over)
      return noticeOf(stationOf(now, around()), now, { projectId: 'p', inside: false, wasOpen: false, toldOfCopying: new Set<string>(), signInAskedByThePage: false })
    }
    const old = { models: [{ ...two[0], shares: null }] }
    expect(notice(old)).toMatchObject({ kind: 'unshared' })
    expect(notice({ ...old, sharesModels: false })).toBeNull()
    expect(notice({ models: [{ ...two[0], shares: false }] })).toBeNull()
  })
})

describe('small readings', () => {
  it('reads a host status line and refuses anything else', () => {
    expect(readHostStatus('{"type":"status","state":"connected","openProject":""}')).toEqual({ state: 'connected', organizationName: null, openProject: '', reason: null, telemetry: null })
    expect(readHostStatus('{"state":"connected","telemetry":"loud"}')).toMatchObject({ state: 'connected', telemetry: null })
    expect(readHostStatus('{"state":"dancing"}')).toBeNull()
    expect(readHostStatus('nonsense')).toBeNull()
  })

  it('suggests a project only when its name clearly fits the model', () => {
    const projects = ['Wohnbau Lindengasse', 'Volksschule Hietzing'].map((name) => ({ id: name, name }))
    expect(rankProjects('Lindengasse_12_Wohnbau.pln', projects, '').likely?.name).toBe('Wohnbau Lindengasse')
    expect(rankProjects('Neubau 3', projects, '').likely).toBeNull()
  })
})
