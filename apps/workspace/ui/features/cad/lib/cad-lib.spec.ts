import { describe, expect, it } from 'vitest'
import type { CadChangeRow, CadConnectionView, CadModelView } from '@/lib/cad/wire'
import { ApiRequestError } from '@/adapters/api/api-error'
import { commonest, groupChanges, guidsOf, typeOfGroup, summarize, tableLines, visibleLines } from './change-table'
import { problemOf } from './client'
import { readHostStatus } from './host'
import { rankProjects } from './project-match'
import { stationOf } from './station'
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

  it('counts an element once however many of its values change', () => {
    expect(
      summarize([row({}), row({ field: 'Name' }), row({ guid: null, action: 'create' })])
    ).toEqual({ rows: 3, elements: 2, deletes: 0, creates: 1 })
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
  it('never prints two different numbers alike', () => {
    expect(formatPair(2.50001, 2.50002, 'de', words)).toEqual({
      before: '2,50001',
      after: '2,50002',
    })
    expect(formatPair(0.8, 0.9, 'de', words)).toEqual({ before: '0,8', after: '0,9' })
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
    linkedProjectId: null,
    linkedProjectName: null,
    ...over,
  })
  const device = {
    id: 'd',
    name: 'PC',
    platform: null,
    connectorVersion: null,
    connectedAt: '2026-01-01',
    lastSeenAt: null,
    live: true,
    problem: null,
  }
  const connection = (over: Partial<CadConnectionView>): CadConnectionView => ({
    installers: [],
    devices: [device],
    models: [],
    ...over,
  })
  const host = (
    state: 'connected' | 'not-connected' | 'offline',
    projectName: string | null = null
  ) => ({ state, projectName })

  it('follows the model of the window it sits in, over another linked one', () => {
    const models = [model({ linkedProjectId: 'p' }), model({ instanceId: 'j', projectName: 'B' })]
    expect(stationOf(connection({ models }), host('connected', 'B'))).toMatchObject({
      kind: 'unlinked',
      model: { projectName: 'B' },
    })
    expect(stationOf(connection({ models }), null)).toMatchObject({
      kind: 'linked',
      projectId: 'p',
    })
  })
  it('asks to connect this machine even while another one is connected', () => {
    expect(
      stationOf(connection({ models: [model({ linkedProjectId: 'p' })] }), host('not-connected'))
        .kind
    ).toBe('not-connected')
  })
  it('tells a machine that is off from one with nothing open', () => {
    expect(stationOf(connection({ devices: [{ ...device, live: false }] }), null).kind).toBe('away')
    expect(stationOf(connection({}), null).kind).toBe('no-model')
    expect(stationOf(connection({ devices: [] }), null).kind).toBe('not-connected')
  })
})

describe('small readings', () => {
  it('reads a host status line and refuses anything else', () => {
    expect(readHostStatus('{"type":"status","state":"connected","projectName":"A"}')).toEqual({
      state: 'connected',
      projectName: 'A',
    })
    expect(readHostStatus('{"state":"dancing"}')).toBeNull()
    expect(readHostStatus('nonsense')).toBeNull()
  })
  it('names a problem by its reason, then by its status', () => {
    expect(problemOf(new ApiRequestError('x', 409, 'several_models'))).toBe('several_models')
    expect(problemOf(new ApiRequestError('x', 403, 'feature-disabled'))).toBe('denied')
    expect(problemOf(new TypeError('fetch failed'))).toBe('network')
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
