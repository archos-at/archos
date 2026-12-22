import type { CadClient, ChangeOnCard } from '@/features/cad'
import { ago, device, guid, ifcId, model, PROJECT_ID, sharedModel } from './cad-model'
import { ROOMS_PLAN, WALL_SCENE } from './cad-plan'
import { connection, unlinked, type CadScene } from './cad-scenes'
import { ApiRequestError } from '@/adapters/api/api-error'
import type {
  CadChangeRow,
  CadChangeState,
  CadCheckRule,
  CadCheckView,
} from '@/lib/cad/wire'

export { device, model, PROJECT_ID, sharedModel }
export { connection, INSTALLERS, isSceneName, SCENES, sceneNamed, type CadScene, type SceneName } from './cad-scenes'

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

/** Steps Archicad cannot try out beforehand: the doors say field by field what becomes of them, the folder only in words. */
export const UNREHEARSED_STEPS = [
  { step: 0, command: 'elements_modify_doors', note: 'Vier Wohnungstüren werden 90 cm breit.', reason: 'Archicad cannot rehearse this command.' },
  { step: 1, command: 'view_create_view_map_folder', note: 'In der Ausschnitt-Mappe entsteht der Ordner „Einreichung“.', reason: 'Archicad cannot rehearse this command.' },
]
export const UNREHEARSED_ROWS: CadChangeRow[] = [
  ...[1, 2, 3, 4].map((index) =>
    row(600 + index, { type: 'Door', elementId: `WT-0${index}`, action: 'modify', field: 'width', before: 0.8, after: 0.9 })
  ),
  row(605, { guid: null, type: null, elementId: 'Einreichung', story: null, action: 'create', field: UNREHEARSED_STEPS[1].note, before: null, after: null }),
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

/** The answer whose highlight is the rooms of a story. */
export const ROOMS_ANSWER = 'cad-rooms-a'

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
  unrehearsed: [],
  takeBack: 'not',
  decidedThrough: null,
  outdatedZones: [],
  waiting: null,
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

const forever = <T>(): Promise<T> => new Promise<T>(() => undefined)
const soon = <T>(value: T, wait = 60): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), wait))
const refuse = (reason: string): Promise<never> =>
  Promise.reject(new ApiRequestError('dev', 503, reason))

export function fakeCadClient(scene: CadScene, changes: ChangeOnCard[] = []): CadClient {
  let linked = scene.connection
  let showing = true
  let shared = scene.shared ?? []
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
    sharingOn: () => soon(true),
    models: () => soon(shared),
    pause: (_project, id, paused) => {
      shared = shared.map((one) => (one.id === id ? { ...one, sharing: paused ? 'paused' : 'on' } : one))
      return soon(shared, 300)
    },
    shown: (_project, answerId) =>
      soon(answerId === ROOMS_ANSWER ? { elements: 42, showing, plan: ROOMS_PLAN } : { elements: 10, showing, plan: SHOWN_PLAN }),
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
