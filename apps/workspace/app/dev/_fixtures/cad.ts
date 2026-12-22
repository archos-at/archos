import type { CadClient, ChangeOnCard } from '@/features/cad'
import { WALL_SCENE } from './cad-plan'
import { ApiRequestError } from '@/adapters/api/api-error'
import type {
  CadChangeRow,
  CadChangeState,
  CadCheckRule,
  CadCheckView,
  CadConnectionView,
  CadInstaller,
  CadDeviceView,
  CadModelView,
} from '@/lib/cad/wire'

export const PROJECT_ID = '3f6b1c1e-5a0e-4a44-9a51-0d6f2f1f7a01'
const NOW = Date.now()
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()
const guid = (index: number): string =>
  `${index.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`
const ifcId = (index: number): string => `2O2Fr$t4X7Zf8NOew3${index.toString().padStart(4, '0')}`

export const device = (over: Partial<CadDeviceView> = {}): CadDeviceView => ({
  id: 'device-1',
  name: 'Studio-PC 04',
  platform: 'windows',
  connectorVersion: '1.0.0',
  connectedAt: ago(60 * 24 * 12),
  lastSeenAt: ago(0),
  live: true,
  problem: null,
  ...over,
})

const guids = (count: number): string[] =>
  Array.from({ length: Math.min(count, 50) }, (_, index) => guid(index + 1))

export const model = (over: Partial<CadModelView> = {}): CadModelView => ({
  deviceId: 'device-1',
  instanceId: guid(900),
  deviceName: 'Studio-PC 04',
  projectKey: 'a'.repeat(64),
  projectName: 'Lindengasse 12, Einreichung',
  projectKind: 'teamwork',
  cadVersion: '28',
  warning: null,
  selection: { count: 17, guids: guids(17) },
  linkedProjectId: PROJECT_ID,
  linkedProjectName: 'Wohnbau Lindengasse',
  ...over,
})

const row = (index: number, over: Partial<CadChangeRow>): CadChangeRow => ({
  guid: guid(index),
  type: 'Wall',
  elementId: `IW-${String(index).padStart(3, '0')}`,
  story: Math.floor(index / 8),
  action: 'set',
  field: 'Feuerwiderstand',
  before: null,
  after: 'EI 90',
  ...over,
})

export const SHORT_ROWS: CadChangeRow[] = [
  row(1, { before: 'EI 60' }),
  row(2, { before: 'EI 60' }),
  row(3, { before: null }),
  row(4, { type: 'Door', elementId: 'T-014', field: 'Lichte Breite', before: 0.8, after: 0.9 }),
  row(5, { type: 'Door', elementId: 'T-015', field: 'Lichte Breite', before: 0.8, after: 0.9 }),
]

export const MIXED_ROWS: CadChangeRow[] = [
  ...Array.from({ length: 214 }, (_, index) =>
    row(index + 1, { before: index % 3 === 0 ? null : 'EI 60' })
  ),
  ...Array.from({ length: 96 }, (_, index) =>
    row(300 + index, {
      type: 'Door',
      elementId: `T-${index + 1}`,
      field: 'Schallschutz',
      before: index % 2 ? 'Rw 32 dB' : null,
      after: `Rw ${37 + (index % 3) * 5} dB`,
    })
  ),
  row(500, {
    type: 'Object',
    elementId: 'M-002',
    action: 'delete',
    field: null,
    before: null,
    after: null,
  }),
  row(501, {
    type: 'Zone',
    elementId: 'R-1.04',
    field: 'Raumname',
    before: 'Abstellraum im Erdgeschoss neben dem Stiegenhaus',
    after: 'Kinderwagen- und Fahrradabstellraum',
  }),
  row(502, { guid: null, type: 'Column', elementId: null, action: 'create', field: null }),
]

const conflictOf = ({ guid, type, elementId, field, before }: CadChangeRow) => ({
  guid,
  type,
  elementId,
  field,
  seen: before,
  now: 'AW 30 HLZ + 16 WDVS',
})
export const CONFLICTS = WALL_SCENE.changes.slice(0, 2).map(conflictOf)

const [WALL_PLAN] = WALL_SCENE.picture.plans
const SHOWN_PLAN = {
  ...WALL_PLAN,
  shapes: WALL_PLAN.shapes.map((shape) =>
    shape.role === 'odd' ? { ...shape, role: 'context' as const } : shape
  ),
}

/** A change with its drawing. */
export function drawn(
  scene: Pick<ChangeOnCard, 'title' | 'changes'> & Partial<ChangeOnCard>,
  status: CadChangeState,
  over: Partial<ChangeOnCard> = {}
): ChangeOnCard {
  return change(status, {
    ...scene,
    ...(status === 'applied'
      ? {
          outcome: { verified: scene.changes.length, unverified: 0, undoName: scene.title },
          revertible: true,
        }
      : {}),
    ...over,
  })
}

export const change = (
  status: CadChangeState,
  over: Partial<ChangeOnCard> = {}
): ChangeOnCard => ({
  id: `change-${status}`,
  projectId: PROJECT_ID,
  cadProjectName: 'Lindengasse 12, Einreichung',
  title: 'Feuerwiderstand der Trennwände auf EI 90 setzen',
  status,
  changes: SHORT_ROWS,
  outcome:
    status === 'applied'
      ? {
          verified: SHORT_ROWS.length,
          unverified: 0,
          undoName: 'Feuerwiderstand der Trennwände auf EI 90 setzen',
        }
      : status === 'refused'
        ? { error: { code: 'drift', message: 'changed', changed: 'none' } }
        : null,
  createdAt: ago(6),
  finishedAt: status === 'previewed' || status === 'applying' ? null : ago(4),
  picture: null,
  rehearsed: true,
  outdatedZones: [],
  reason: null,
  leftOut: [],
  leftOutByPerson: [],
  revertible: false,
  revertOf: null,
  revertedBy: null,
  supersededBy: null,
  ...over,
})

const finding = (
  index: number,
  reading: string,
  name: string | null = `T-${String(index).padStart(3, '0')}`
) => ({ globalId: ifcId(index), name, storeyName: index % 2 ? 'EG' : '1. OG', reading })

const rule = (ruleId: string, over: Partial<CadCheckRule>): CadCheckRule => ({
  ruleId,
  source: 'OIB-RL 4',
  clause: '2.9.1',
  title: 'Lichte Durchgangsbreite von Türen',
  threshold: 'mindestens 0,80 m',
  hint: null,
  passed: 12,
  failed: 0,
  undecidable: 0,
  failures: [],
  unknowns: [],
  ...over,
})

export const check = (over: Partial<CadCheckView> = {}): CadCheckView => ({
  cadProjectName: 'Lindengasse 12, Einreichung',
  checkedAt: ago(38),
  changedSince: false,
  report: {
    buildingClass: 4,
    mainUse: 'Wohnen',
    coverage: [{ type: 'Wall', inModel: 255, inFile: 255 }, { type: 'Door', inModel: 83, inFile: 83 }],
    elementCount: 1284,
    truncated: false,
    rulesNotApplicable: 7,
    rules: [
      rule('door-width', {
        failed: 9,
        failures: Array.from({ length: 9 }, (_, index) => finding(index + 1, `0,7${index % 5} m`)),
      }),
      rule('wall-fire', {
        source: 'OIB-RL 2',
        clause: '3.1',
        title: 'Feuerwiderstand von Trennwänden',
        threshold: 'REI 60',
        failed: 2,
        failures: [finding(21, 'EI 30', 'IW-021'), finding(22, 'EI 30', null)],
      }),
      rule('stair', {
        clause: '3.2.1',
        title: 'Steigungsverhältnis der Haupttreppe',
        threshold: 'höchstens 18 cm',
        undecidable: 1,
        passed: 0,
        unknowns: [finding(31, 'keine Angabe', 'TR-01')],
      }),
      rule('height', {
        source: 'OIB-RL 3',
        clause: '11.2',
        title: 'Raumhöhe von Aufenthaltsräumen',
        threshold: 'mindestens 2,50 m',
      }),
      rule('ramp', {
        clause: '2.1',
        title: 'Neigung von Rampen',
        threshold: 'höchstens 6 %',
        passed: 0,
        hint: 'Im Modell ist keine Rampe erfasst.',
      }),
    ],
    missing: [{ path: 'Pset_StairCommon.RiserHeight', elements: 1 }],
  },
  ...over,
})

export const INSTALLERS: CadInstaller[] = [
  { system: 'windows', signed: false },
  { system: 'macos', signed: false },
]

const connection = (over: Partial<CadConnectionView> = {}): CadConnectionView => ({
  installers: INSTALLERS,
  devices: [device()],
  models: [model()],
  ...over,
})

export interface CadScene {
  connection: CadConnectionView | 'loading' | 'failed'
  host?: string
  projects?: string[]
  show?: 'missing' | 'failed'
}

const unlinked = model({
  linkedProjectId: null,
  linkedProjectName: null,
  projectName: 'Lindengasse_12_Wohnbau.pln',
})

export const SCENES = {
  linked: { connection: connection() },
  unlinked: { connection: connection({ models: [unlinked] }) },
  loading: { connection: 'loading' },
  failed: { connection: 'failed' },
  'not-connected': { connection: { installers: INSTALLERS, devices: [], models: [] } },
  'not-connected-inside': { connection: { installers: INSTALLERS, devices: [], models: [] }, host: 'not-connected' },
  connecting: { connection: { installers: INSTALLERS, devices: [], models: [] }, host: 'connecting' },
  away: { connection: { installers: INSTALLERS, devices: [device({ live: false, lastSeenAt: ago(190) })], models: [] } },
  'no-projects': { connection: connection({ models: [unlinked] }), projects: [] },
  'no-model': { connection: { installers: INSTALLERS, devices: [device()], models: [] } },
  trouble: { connection: { installers: INSTALLERS, devices: [device({ problem: 'x' })], models: [] } },
} satisfies Record<string, CadScene>

export type SceneName = keyof typeof SCENES
export const isSceneName = (value: string | null): value is SceneName =>
  value !== null && Object.hasOwn(SCENES, value)

const forever = <T>(): Promise<T> => new Promise<T>(() => undefined)
const soon = <T>(value: T, wait = 60): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), wait))
const refuse = (reason: string): Promise<never> =>
  Promise.reject(new ApiRequestError('dev', 503, reason))

export function fakeCadClient(scene: CadScene, changes: ChangeOnCard[] = []): CadClient {
  let linked = scene.connection
  let showing = true
  return {
    live: false,
    connection: () =>
      linked === 'loading' ? forever() : linked === 'failed' ? refuse('network') : soon(linked),
    createCode: () =>
      soon({
        code: 'one-time-code-for-the-preview-only',
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      }),
    createProject: () => soon('project-new', 400),
    removeDevice: (id) => {
      if (linked !== 'loading' && linked !== 'failed')
        linked = { ...linked, devices: linked.devices.filter((entry) => entry.id !== id) }
      return soon(undefined)
    },
    link: () => {
      linked = connection()
      return soon(undefined, 500)
    },
    unlink: () => {
      linked = connection({ models: [unlinked] })
      return soon(undefined)
    },
    shown: () => soon({ elements: 10, showing, plan: SHOWN_PLAN }),
    show: (_project, { mode }) => {
      if (scene.show === 'failed') return refuse('unavailable')
      showing = mode !== 'clear'
      return soon({ shown: scene.show === 'missing' ? 0 : 1, notFound: 0 }, 250)
    },
    revert: (_project, id) => {
      const at = changes.findIndex((entry) => entry.id === id)
      const found = changes[at]
      if (!found) return refuse('gone')
      if (id === 'edited-since')
        return soon<ChangeOnCard>(
          {
            ...found,
            status: 'refused',
            outcome: {
              error: { code: 'drift', message: 'x', changed: 'none' },
              conflicts: CONFLICTS,
            },
          },
          700
        )
      changes[at] = { ...found, revertible: false, revertedBy: 'later' }
      return soon(changes[at], 900)
    },
    work: (_project, callId) => soon({ status: 'running', callId }),
    change: (_project, id) => {
      const found = changes.find((entry) => entry.id === id)
      return found ? soon(found) : refuse('gone')
    },
  }
}
