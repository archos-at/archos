import type { CadClient, ChangeOnCard } from '@/features/cad'
import { ago, device, guid, model, pausedBy, PROJECT_ID, sharedModel, standing } from './cad-model'
import { ROOMS_PLAN, WALL_SCENE } from './cad-plan'
import { connection, unlinked, type CadScene } from './cad-scenes'
import { ApiRequestError } from '@/adapters/api/api-error'
import type {
  CadChangeRow,
  CadChangeState,
} from '@/lib/cad/wire'

export { device, model, pausedBy, PROJECT_ID, sharedModel, standing }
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
  row(4, { type: 'Door', elementId: 'T-014', field: 'width', before: 0.8, after: 0.9 }),
  row(5, { type: 'Door', elementId: 'T-015', field: 'width', before: 0.8, after: 0.9 }),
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
export const REACHING_STEPS: ChangeOnCard['unrehearsed'] = [
  {
    step: 0,
    command: 'library_set_library_part_scripts',
    note: 'Handlauf des Geländers auf 90 cm setzen',
    reason: 'Archicad cannot rehearse this command.',
    touches: [{ does: 'changes', what: '\\\\buero-server\\bibliothek\\Geländer Büro.gsm' }],
  },
  {
    step: 1,
    command: 'favorites_import_favorites',
    note: 'Türfavoriten des Büros laden',
    reason: 'Archicad cannot rehearse this command.',
    touches: [{ does: 'reads', what: '\\\\buero-server\\favoriten\\Türen 2026.prf' }],
  },
  {
    step: 2,
    command: 'navigator_publish_publisher_set',
    note: 'Einreichpläne ausgeben',
    reason: 'Archicad cannot rehearse this command.',
    touches: [{ does: 'publishes', what: 'Einreichung → \\\\buero-server\\ausgang\\Lindengasse 12\\Einreichung' }],
  },
  {
    step: 3,
    command: 'ifc_ifc_file_operation',
    note: 'Neuen Stand als IFC für die Statik ablegen',
    reason: 'Archicad cannot rehearse this command.',
    touches: [{ does: 'replaces', what: '\\\\buero-server\\austausch\\Statik\\Lindengasse 12.ifc' }],
  },
]
export const UNREHEARSED_ROWS: CadChangeRow[] = [
  ...[1, 2, 3, 4].map((index) =>
    row(600 + index, { type: 'Door', elementId: `WT-0${index}`, action: 'modify', field: 'width', before: 0.8, after: 0.9 })
  ),
  row(605, { guid: null, type: null, elementId: 'Einreichung', story: null, action: 'create', field: UNREHEARSED_STEPS[1].note, before: null, after: null }),
]
export const REACHING_ROWS: CadChangeRow[] = REACHING_STEPS.map(({ step, note }) =>
  row(610 + step, { guid: null, type: null, elementId: null, story: null, action: 'modify', field: note, before: null, after: null })
)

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

const plain = (over: Partial<CadChangeRow>): CadChangeRow => ({ guid: null, type: null, elementId: null, story: null, action: 'modify', field: null, before: null, after: null, ...over })

export const GONE_ROWS = [
  plain({ type: 'Story', elementId: 'Dachgeschoss', action: 'delete', before: { elements: 34 } }),
  plain({ action: 'delete', field: 'Die Klassifizierung „ÖNORM B 1801 alt“ wird mit ihren 12 Einträgen gelöscht.' }),
]

export const PLAN_ROWS = [
  plain({ type: 'Section', elementId: 'C-C', action: 'create' }),
  plain({ type: 'Layout', elementId: '204 Schnitte', action: 'create' }),
  plain({ type: 'Drawing', elementId: 'Schnitt C-C 1:50', action: 'create' }),
]

export const PLAN_STEPS = [
  'Schnitt C-C durch das Stiegenhaus anlegen',
  'Layout 204 im Format A1 anlegen',
  'Schnitt C-C im Maßstab 1:50 auf Layout 204 setzen',
].map((note, step) => ({ step, command: 'any', note, reason: '' }))

export const STAIR_ROWS = [
  ['flightWidth', 1.1, 1.2],
  ['stepNum', 17, 18],
  ['riserHeight', 0.176, 0.167],
  ['treadDepth', 0.27, 0.29],
  ['fixPoint', 1, 2],
  ['numberingType', 1, 3],
].map(([field, before, after]) => plain({ guid: 'B0000000-0000-4000-8000-000000000077', type: 'Stair', elementId: 'ST-01', story: 0, field: String(field), before, after }))

const settingsOf = (type: string, elementId: string | null, fields: readonly (readonly [string, unknown, unknown])[]) =>
  fields.map(([field, before, after]) => plain({ type, elementId, field, before, after }))

export const SETTING_ROWS = [
  ...settingsOf('Story', '1. Obergeschoss', [['name', '1. Obergeschoss', '1. OG'], ['height', 3, 2.8]]),
  ...settingsOf('Layout', '204 Schnitte', [['horizontalSize', 841, 1189], ['verticalSize', 594, 841], ['customLayoutNumber', '', 'A-204']]),
  ...settingsOf('View', 'Grundriss EG', [['layerCombination', 'Entwurf', 'Einreichung'], ['drawingScale', 50, 100]]),
  ...settingsOf('Pen', '12', [['penWidth', 0.18, 0.25], ['penColor', '#000000', '#C0392B']]),
]

export const SETTING_STEPS = [
  'Das 1. Obergeschoss heißt „1. OG“ und wird 2,80 m hoch',
  'Layout 204 wird zum A0-Blatt mit der Nummer A-204',
  'Der Ausschnitt Grundriss EG zeigt die Einreichung im Maßstab 1:100',
  'Stift 12 wird rot und dicker',
].map((note, step) => ({ step, command: 'any', note, reason: '' }))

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
      shared = shared.map((one) =>
        one.id === id ? { ...one, standing: { ...one.standing, copying: paused ? pausedBy(null) : { kind: 'on' as const, since: ago(0) } } } : one
      )
      return soon(shared, 300)
    },
    shown: (_project, answerId) =>
      soon(answerId === ROOMS_ANSWER ? { elements: 42, showing, paintedNothing: false, plan: ROOMS_PLAN } : { elements: 10, showing, paintedNothing: false, plan: WALL_SCENE.picture.plan }),
    show: (_project, { mode }) => {
      if (scene.show === 'failed') return refuse('unavailable')
      showing = mode !== 'clear'
      return soon({ shown: scene.show === 'missing' ? 0 : 1, notFound: 0 }, 250)
    },
    reveal: (_project, id) => (id.includes('away') ? refuse('no_model') : soon(undefined, 500)),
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
