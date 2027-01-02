import type { ChangeOnCard } from '@/features/cad'
import type { CadChangeRow } from '@/lib/cad/wire'

type Picture = NonNullable<ChangeOnCard['picture']>
type Plan = NonNullable<Picture['plan']>
type Shape = Plan['shapes'][number]
type Role = Shape['role']
type Point = Shape['points'][number]

const guidOf = (index: number): string =>
  `${index.toString(16).padStart(8, '0')}-2222-4222-8222-222222222222`

interface Element {
  guid: string
  type: string
  id: string
  part: 'facade' | 'core' | 'inner' | 'door' | 'window' | 'room'
  points: Point[]
  name?: string
}

let count = 0
const element = (
  type: string,
  part: Element['part'],
  id: string,
  points: Point[],
  name?: string
): Element => ({ guid: guidOf(++count), type, part, id, points, name })

const box = (left: number, bottom: number, right: number, top: number): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
]

const along = (a: Point, b: Point, thick: number): Point[] => {
  const half = thick / 2
  return a[1] === b[1]
    ? box(Math.min(a[0], b[0]), a[1] - half, Math.max(a[0], b[0]), a[1] + half)
    : box(a[0] - half, Math.min(a[1], b[1]), a[0] + half, Math.max(a[1], b[1]))
}

const facade = (id: number, a: Point, b: Point): Element =>
  element('Wall', 'facade', `AW-${String(id).padStart(2, '0')}`, along(a, b, 0.45))
const core = (id: string, a: Point, b: Point): Element =>
  element('Wall', 'core', id, along(a, b, 0.2))
const inner = (id: number, a: Point, b: Point, thick = 0.12): Element =>
  element('Wall', 'inner', `IW-${String(id).padStart(2, '0')}`, along(a, b, thick))
const door = (id: number, x: number, y: number, upright = false): Element =>
  element(
    'Door',
    'door',
    `T-${String(id).padStart(2, '0')}`,
    upright ? box(x - 0.12, y - 0.45, x + 0.12, y + 0.45) : box(x - 0.45, y - 0.12, x + 0.45, y + 0.12)
  )
const glass = (id: number, x: number, y: number, upright = false): Element =>
  element(
    'Window',
    'window',
    `F-${String(id).padStart(2, '0')}`,
    upright ? box(x - 0.23, y - 0.8, x + 0.23, y + 0.8) : box(x - 0.8, y - 0.23, x + 0.8, y + 0.23)
  )
const room = (id: string, name: string, points: Point[]): Element =>
  element('Zone', 'room', id, points, name)

/** An invented storey of a housing block: two flats around a stairwell. */
const STORY: Element[] = [
  room('2.01', 'Zimmer', box(0.2, 0.2, 4, 4.4)),
  room('2.02', 'Zimmer', box(0.2, 4.5, 4, 8.8)),
  room('2.03', 'Wohnküche', box(4.1, 0.2, 9.9, 5.2)),
  room('2.04', 'Bad', box(4.1, 6.5, 6.6, 8.8)),
  room('2.05', 'Gang', box(4.1, 5.3, 9.9, 6.4)),
  room('2.06', 'Wohnküche', box(10.1, 0.2, 15.9, 5.2)),
  room('2.07', 'Gang', box(10.1, 5.3, 15.9, 6.4)),
  room('2.08', 'Bad', box(13.4, 6.5, 15.9, 8.8)),
  room('2.09', 'Zimmer', box(16, 0.2, 19.8, 4.4)),
  room('2.10', 'Zimmer', box(16, 4.5, 19.8, 8.8)),
  room('2.11', 'Stiegenhaus', box(6.8, 9.2, 11, 12.8)),
  room('2.12', 'Lift', box(11.3, 9.3, 13, 11.6)),
  facade(1, [0, 0], [10, 0]),
  facade(2, [10, 0], [20, 0]),
  facade(3, [20, 0], [20, 4.5]),
  facade(4, [20, 4.5], [20, 9]),
  facade(5, [20, 9], [13.3, 9]),
  facade(6, [6.7, 9], [0, 9]),
  facade(7, [0, 9], [0, 4.5]),
  facade(8, [0, 4.5], [0, 0]),
  facade(9, [6.7, 9], [10, 9]),
  facade(10, [10, 9], [13.3, 9]),
  core('AW-Stiege-01', [6.7, 9], [6.7, 13]),
  core('AW-Stiege-02', [6.7, 13], [11.15, 13]),
  core('AW-Lift-01', [11.15, 11.7], [13.1, 11.7]),
  core('AW-Lift-02', [13.1, 11.7], [13.1, 9]),
  core('AW-Lift-03', [11.15, 13], [11.15, 9]),
  inner(1, [4.05, 0], [4.05, 9]),
  inner(2, [0, 4.45], [4.05, 4.45]),
  inner(3, [4.05, 5.25], [10, 5.25]),
  inner(4, [4.05, 6.45], [10, 6.45]),
  inner(5, [6.65, 6.45], [6.65, 9]),
  inner(6, [10, 0], [10, 9], 0.25),
  inner(7, [10, 5.25], [15.95, 5.25]),
  inner(8, [10, 6.45], [15.95, 6.45]),
  inner(9, [13.35, 6.45], [13.35, 9]),
  inner(10, [15.95, 0], [15.95, 9]),
  inner(11, [15.95, 4.45], [20, 4.45]),
  door(1, 8.2, 9),
  door(2, 11.9, 9),
  door(3, 4.05, 3.7, true),
  door(4, 4.05, 5.9, true),
  door(5, 5.3, 6.45),
  door(6, 7.2, 5.25),
  door(7, 8.2, 6.45),
  door(8, 12.8, 5.25),
  door(9, 11.9, 6.45),
  door(10, 14.6, 6.45),
  door(11, 15.95, 5.9, true),
  door(12, 15.95, 3.7, true),
  glass(1, 2, 0),
  glass(2, 5.8, 0),
  glass(3, 8.3, 0),
  glass(4, 11.8, 0),
  glass(5, 14.3, 0),
  glass(6, 18, 0),
  glass(7, 0, 2.2, true),
  glass(8, 0, 6.8, true),
  glass(9, 20, 2.2, true),
  glass(10, 20, 6.8, true),
]

const HEIGHTS: Partial<Record<Element['part'], Pick<Shape, 'base' | 'height'>>> = {
  facade: { base: 0, height: 2.8 },
  core: { base: 0, height: 2.8 },
  inner: { base: 0, height: 2.6 },
  door: { base: 0, height: 2.1 },
  window: { base: 0.9, height: 1.4 },
}
const FOOTPRINT: Point[] = [[0, 0], [20, 0], [20, 9], [13.1, 9], [13.1, 13], [6.7, 13], [6.7, 9], [0, 9]]
const FLOOR = 3

const planWith = (roleOf: (one: Element) => Role, story = 2, storyName = '2. OG'): Plan => ({
  story,
  storyName,
  shapes: STORY.map((one) => ({
    guid: one.guid,
    type: one.type,
    points: one.points,
    closed: true,
    role: roleOf(one),
    name: one.name ?? null,
    ...HEIGHTS[one.part],
  })),
  elevation: story * FLOOR,
  height: FLOOR,
  below: Array.from({ length: story }, (_, at) => ({
    base: (at - story) * FLOOR,
    height: FLOOR,
    outlines: [FOOTPRINT],
  })),
})

const rowsOf = (
  chosen: readonly Element[],
  valuesOf: (one: Element, index: number) => Pick<CadChangeRow, 'field' | 'before' | 'after'>[],
  action: CadChangeRow['action'] = 'set'
): CadChangeRow[] =>
  chosen.flatMap((one, index) =>
    valuesOf(one, index).map((values) => ({
      guid: one.guid,
      type: one.type,
      elementId: one.id,
      story: 2,
      action,
      ...values,
    }))
  )

const drawnAs = (plan: Plan, composites: Picture['composites'] = {}, unlike: readonly Element[] = []): Picture & { plan: Plan } => ({
  plan,
  composites,
  unlike: unlike.map(({ guid }) => guid),
})

type Scene = Pick<ChangeOnCard, 'title' | 'changes' | 'reason' | 'leftOut' | 'picture'>

const OLD = 'AW 25 HLZ + 18 WDVS'
const NEW = 'AW 38 HLZ + 14 WDVS'
const outer = STORY.filter(({ part }) => part === 'facade' || part === 'core')

export const WALL_SCENE = {
  title: `15 Außenwände im 2. OG bekommen ${NEW}`,
  reason: 'Die übrigen Geschosse haben diesen Aufbau schon.',
  leftOut: [{ what: '3 Wände im Dachgeschoss', why: 'Sie gehören nicht zum 2. OG.' }],
  changes: rowsOf(outer, ({ part }) => [
    { field: 'Aufbau', before: part === 'core' ? '20 cm Stahlbeton' : OLD, after: NEW },
  ]).map((row) => ({
    ...row,
    section: {
      before: { thickness: 0.45, outerFace: 0.45 },
      after: { thickness: 0.52, outerFace: 0.52 },
    },
  })),
  picture: drawnAs(
    planWith(({ part }) => (part === 'facade' || part === 'core' ? 'changed' : 'context')),
    {
      [OLD]: {
        thickness: 0.45,
        layers: [
          { name: 'Außenputz', thickness: 0.005, core: false },
          { name: 'Dämmung', thickness: 0.18, core: false },
          { name: 'Hochlochziegel', thickness: 0.25, core: true },
          { name: 'Innenputz', thickness: 0.015, core: false },
        ],
      },
      [NEW]: {
        thickness: 0.52,
        layers: [
          { name: 'Dämmung', thickness: 0.14, core: false },
          { name: 'Hochlochziegel', thickness: 0.38, core: true },
        ],
      },
    },
    outer.filter(({ part }) => part === 'core')
  ),
} satisfies Scene

const upstairs = (story: number, { guid, ...one }: (typeof WALL_SCENE.changes)[number]): CadChangeRow => ({ ...one, guid: aboveOf(story, guid), story })
const aboveOf = (story: number, guid: string | null): string | null => guid && `${story}${guid.slice(1)}`
const WALLS_ON = { 1: WALL_SCENE.changes.slice(0, 10), 2: WALL_SCENE.changes, 3: WALL_SCENE.changes.slice(0, 8), 4: WALL_SCENE.changes.slice(0, 5) }
const wallsOf = (story: 1 | 3, storyName: string): Plan => {
  const changed = new Set(WALLS_ON[story].map(({ guid }) => guid))
  const plan = planWith(({ guid }) => (changed.has(guid) ? 'changed' : 'context'), story, storyName)
  return { ...plan, shapes: plan.shapes.map((shape) => ({ ...shape, guid: aboveOf(story, shape.guid) })) }
}

/** Three stories drawn, and a fourth that Archicad did not answer for in time. */
export const STORIES_SCENE = {
  ...WALL_SCENE,
  title: `38 Außenwände bekommen ${NEW}`,
  reason: null,
  leftOut: [],
  changes: [
    ...WALL_SCENE.changes,
    ...WALLS_ON[1].map((row) => upstairs(1, row)),
    ...WALLS_ON[3].map((row) => upstairs(3, row)),
    ...WALLS_ON[4].map((row) => upstairs(4, row)),
  ],
  picture: { ...WALL_SCENE.picture, furtherPlans: [wallsOf(1, '1. OG'), wallsOf(3, '3. OG'), { story: 4, storyName: 'Dachgeschoss', shapes: [] }] },
} satisfies Scene

export const NARROWER = 'Vor dem Lift im Stiegenhaus bleiben 1,13 m, bisher waren es 1,20 m.'

const doors = STORY.filter(({ part }) => part === 'door')
export const DOOR_SCENE = {
  title: '12 Türen im 2. OG bekommen neue Nummern, ab dem Stiegenhaus im Uhrzeigersinn',
  reason: null,
  leftOut: [],
  changes: rowsOf(doors, (one, index) => [
    { field: 'General_ElementID', before: one.id, after: `T2.${String(index + 1).padStart(2, '0')}` },
  ]),
  picture: drawnAs(planWith(({ part }) => (part === 'door' ? 'changed' : 'context'))),
} satisfies Scene

const SURFACE = 'Putz, weiß gestrichen'
export const SURFACE_SCENE = {
  title: '10 Außenwände im 2. OG bekommen eine neue Oberfläche',
  reason: null,
  leftOut: [],
  changes: rowsOf(STORY.filter(({ part }) => part === 'facade'), () => [
    { field: 'referenceMaterial', before: 'Klinker, rot', after: SURFACE },
    { field: 'referenceMaterial.overridden', before: false, after: true },
  ]),
  picture: drawnAs(planWith(({ part }) => (part === 'facade' ? 'changed' : 'context'))),
} satisfies Scene

export const LEFT_ZONES = STORY.filter(({ id }) => ['2.03', '2.06'].includes(id)).map(({ guid, id, name }) => ({
  guid,
  elementId: id,
  story: 2,
  name,
  number: id,
}))

const offices = STORY.filter(({ id, part }) => part === 'room' && ['2.09', '2.10'].includes(id))
export const ROOMS_PLAN = planWith((one) => (one.part === 'room' ? 'changed' : 'context'))

export const ROOM_SCENE = {
  title: '2 Zimmer im 2. OG werden Büros',
  reason: null,
  leftOut: [],
  changes: rowsOf(offices, ({ name }) => [{ field: 'Nutzung', before: name, after: 'Büro' }]),
  picture: drawnAs(planWith((one) => (offices.includes(one) ? 'changed' : 'context'))),
} satisfies Scene

const partition = STORY.filter(({ id }) => id === 'IW-02')
const BY = 0.3
const around = planWith((one) => (partition.includes(one) ? 'left' : 'context'))
export const MOVED_SCENE = {
  title: 'Die Wand zwischen 2.01 und 2.02 rückt um 30 cm nach Norden',
  reason: null,
  leftOut: [],
  changes: rowsOf(partition, () => ['begCoordinate.y', 'endCoordinate.y'].map((field) => ({ field, before: 4.45, after: 4.45 + BY })), 'modify'),
  picture: {
    carried: [{ type: 'Door', count: 1 }],
    ...drawnAs({
      ...around,
      shapes: around.shapes.flatMap((shape): Shape[] =>
        shape.role === 'left'
          ? [
              { ...shape, guid: null, leftBy: shape.guid ?? undefined },
              { ...shape, role: 'changed', points: shape.points.map(([x, y]): Point => [x, y + BY]) },
            ]
          : [shape]
      ),
    }),
  },
} satisfies Scene

const windows = STORY.filter(({ part }) => part === 'window')
const SILLS = [0.15, 0.3]
const raisedBy = (index: number): number => SILLS[index % 4 === 3 ? 1 : 0]
export const SILL_SCENE = {
  title: 'Die Fenster im 2. OG bekommen höhere Parapete',
  reason: null,
  leftOut: [],
  changes: rowsOf(windows, (_, index) => [{ field: 'sillHeight', before: 0.9, after: 0.9 + raisedBy(index) }], 'modify'),
  picture: drawnAs({
    ...planWith(({ part }) => (part === 'window' ? 'changed' : 'context')),
    shapes: planWith(({ part }) => (part === 'window' ? 'changed' : 'context')).shapes.map((shape): Shape => {
      const index = windows.findIndex(({ guid }) => guid === shape.guid)
      if (index < 0) return shape
      const was = { base: 0.9, height: shape.height ?? 1.4 }
      return { ...shape, was, height: was.height, base: was.base + raisedBy(index) }
    }),
  }),
} satisfies Scene

const lowered = planWith(({ part }) => (part === 'facade' ? 'changed' : 'context'))
export const LOWER_WALL_SCENE = {
  title: '10 Außenwände im 2. OG enden unter der Decke',
  reason: null,
  leftOut: [],
  changes: rowsOf(STORY.filter(({ part }) => part === 'facade'), () => [{ field: 'height', before: 3, after: 2.75 }], 'modify'),
  picture: drawnAs({
    ...lowered,
    shapes: lowered.shapes.map((shape): Shape => (shape.role === 'changed' ? { ...shape, was: { base: 0, height: 3 }, base: 0, height: 2.75 } : shape)),
  }),
} satisfies Scene

/** A sentence that does not begin with the number, and no drawing. */
export const WORDED_SCENE = {
  title: `Außenwände im 2. OG auf ${NEW} setzen`,
  changes: WALL_SCENE.changes,
} satisfies Partial<ChangeOnCard>
