import { z } from 'zod'
import type { BimSubjectReadings } from '@/lib/bim/reading-types'
import { cadCautionSchema, type CadCaution } from './caution-wire'
import { CAD_TELEMETRY, type CadTelemetry } from './machine-telemetry'
import { cadMeasuredFromSchema } from './read-wire'
import { compositeLayersSchema, type CadPicture, type CadPlan } from './picture'
import type { CadInstaller } from './setup-wire'
import { cadTrailSchema } from './take-back-wire'
import { cadSyncUpdateFields } from './update-wire'

export const CAD_PROTOCOL = 1
export const CAD_LIMITS = {
  waitSeconds: 25,
  liveSeconds: 60,
  resultBytes: 2_000_000,
  rows: 500,
  steps: 25,
  propertyValues: 2000,
} as const

export const CAD_CALL_KINDS = [
  'overview',
  'elements',
  'properties',
  'commands',
  'command',
  'call',
  'rehearse',
  'apply',
  'undo',
  'show',
  'zones',
  'publish',
  'reveal',
] as const
export type CadCallKind = (typeof CAD_CALL_KINDS)[number]

export const CAD_ERROR_CODES = ['drift', 'refused', 'invalid', 'archicad', 'unavailable', 'drawing', 'timeout', 'unlicensed', 'internal'] as const
export type CadErrorCode = (typeof CAD_ERROR_CODES)[number]

export const UNLICENSED_MESSAGE =
  'The CAD program runs in demo mode and does not export the entire model. Start it with a licence, then ask again. Nothing was exported.'

const text = (max: number) => z.string().trim().min(1).max(max)
const guid = z.guid()
export const ifcGlobalId = z.string().regex(/^[0-9A-Za-z_$]{22}$/)
export const projectKey = z.string().regex(/^[0-9a-f]{64}$/)
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])
export const cadSettableSchema = z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string().max(400)).max(100)])

const NOT_STORABLE = /\u0000/g

function storable(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(NOT_STORABLE, '').toWellFormed()
  if (Array.isArray(value)) return value.map(storable)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [storable(key), storable(inner)]))
}

/** What a machine sends, without the characters Postgres refuses in text and jsonb. */
export const fromMachine = <Schema extends z.ZodType>(schema: Schema) => z.preprocess(storable, schema)

export const cadCallErrorSchema = z.object({
  code: z.enum(CAD_ERROR_CODES),
  message: z.string().max(2000),
  changed: z.enum(['none', 'unknown', 'all']).default('none'),
})
export type CadCallError = z.infer<typeof cadCallErrorSchema>

export const cadSelectionSchema = z.object({
  count: z.number().int().min(0),
  guids: z.array(guid).max(50),
  types: z.record(z.string().max(60), z.number().int().min(1)).nullish(),
})
export type CadSelection = z.infer<typeof cadSelectionSchema>

export const CAD_WAITING = ['question', 'drawing'] as const
export type CadWaiting = (typeof CAD_WAITING)[number]

export const cadEnrollSchema = z.object({
  code: z.string().max(200),
  deviceName: text(120),
  platform: z.enum(['windows', 'macos', 'linux']),
  deviceModel: text(120).nullable().default(null),
  connectorVersion: text(40),
  telemetry: z.enum(CAD_TELEMETRY).default('on'),
})

export const cadInstanceSchema = z.object({
  instanceId: guid,
  projectName: z.string().trim().max(300),
  projectKey,
  projectKind: z.enum(['solo', 'teamwork', 'untitled']),
  archicadVersion: text(40),
  tapirVersion: z.string().max(40).nullable(),
  warning: z.string().max(1000).nullable(),
  modelRevision: z.string().max(200).nullable(),
  selection: cadSelectionSchema.nullable(),
  waiting: z.enum(CAD_WAITING).nullable().default(null),
  highlighted: z.boolean().default(false),
  stateHash: projectKey.nullable().default(null),
})
export type CadInstanceReport = z.infer<typeof cadInstanceSchema>

export const cadDeviceProblemSchema = z.object({ reason: text(80), message: z.string().max(1000), instanceId: guid.nullish() })
export type CadDeviceProblem = z.infer<typeof cadDeviceProblemSchema>

export const cadSyncSchema = z.object({
  protocol: z.literal(CAD_PROTOCOL),
  connectorVersion: text(40),
  busy: z.boolean(),
  workingOn: z.array(guid).max(50).default([]),
  waitSeconds: z.number().min(0).max(CAD_LIMITS.waitSeconds),
  instances: z
    .array(cadInstanceSchema)
    .max(10)
    .refine((all) => new Set(all.map((one) => one.instanceId.toLowerCase())).size === all.length, 'An instance is reported twice.'),
  problems: z.array(cadDeviceProblemSchema).max(10),
  accepts: z.array(text(80)).max(50).default([]),
  telemetry: z.enum(CAD_TELEMETRY).default('on'),
  ...cadSyncUpdateFields,
})
export type CadSyncRequest = z.infer<typeof cadSyncSchema>

export const cadResultSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('completed'), result: z.record(z.string(), z.unknown()) }),
  z.object({ outcome: z.literal('failed'), error: cadCallErrorSchema }),
])
export type CadResult = z.infer<typeof cadResultSchema>

const column = z.string().trim().min(1).max(200)
const EVERY_MODEL_HAS =
  'Properties every model has: General_ElementID (the ID, such as T-201), Construction_CompositeName, General_Thickness, ModelView_LayerName, ' +
  'Category_Position (outside or inside), Category_RenovationStatus, Zone_ZoneName, Zone_ZoneNumber, Zone_ZoneCategoryName (the usage of a room). Offices add their own, such as a door number or a fire rating: `view: properties` finds them.'
const rowsPage = {
  limit: z.number().int().min(1).max(CAD_LIMITS.rows).default(100).describe(`Rows to return, at most ${CAD_LIMITS.rows}.`),
  offset: z.number().int().min(0).default(0).describe('Rows to skip, for the next page.'),
}

export const cadWalkSchema = z.strictObject({
  startRoom: text(200).optional().describe('The name of the room the walk starts at on each story, as the model spells it. Its own doors come first. A name the story does not have is answered with the names it has.'),
  startAt: guid.optional().describe('Instead of `startRoom`: the element the walk starts at, such as the entrance door.'),
  direction: z.enum(['clockwise', 'counterclockwise']).default('clockwise'),
}).refine((walk) => (walk.startRoom === undefined) !== (walk.startAt === undefined), 'Give either `startRoom` or `startAt`.')

export const elementsChosen = {
  types: z.array(text(60)).max(30).optional().describe('Archicad element types, e.g. Wall, Door, Window, Zone, Slab.'),
  stories: z.array(z.number().int()).max(100).optional().describe('Story indexes from `view: overview`: 0 is the ground floor, 2 the second floor above it.'),
  selected: z.boolean().optional().describe('Only what the person has selected in Archicad now.'),
  guids: z.array(guid).max(CAD_LIMITS.rows).optional().describe('Archicad element GUIDs.'),
  ifcGlobalIds: z.array(ifcGlobalId).max(CAD_LIMITS.rows).optional().describe('IFC GlobalIds, as bim-model-query and a check name elements.'),
  where: z
    .array(
      z.strictObject({
        property: column,
        operator: z.enum(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'empty', 'notEmpty']),
        value: cell.optional(),
      })
    )
    .max(10)
    .optional()
    .describe('Conditions that must all hold. `ne` includes elements that have the property but no value; add `notEmpty` to leave those out. Numbers are SI: metres, square metres, cubic metres; angles in degrees.'),
}

export const cadElementsInputSchema = z.strictObject({
  ...elementsChosen,
  walk: cadWalkSchema.optional().describe(`Rows in the order of a walk once round each story, for at most ${CAD_LIMITS.rows} matches.`),
  columns: z.array(column).max(30).optional().describe(`Properties to return. ${EVERY_MODEL_HAS} Place_Clockwise is the place on a walk round the story.`),
  ...rowsPage,
})

export const cadPropertiesInputSchema = z.strictObject({
  search: z.string().trim().max(200).optional().describe('Part of a property name, in the language the office named it.'),
  limit: z.number().int().min(1).max(200).default(50),
})
export const cadCommandsInputSchema = z.strictObject({ keywords: z.array(text(60)).min(1).max(8).describe('English words, e.g. ["stairs"].') })
export const cadCommandInputSchema = z.strictObject({ name: text(200).describe('A command name from `view: commands`.') })
export const cadCallInputSchema = z.strictObject({
  name: text(200).describe('A command with access `read` or `screen`, from `view: commands`.'),
  arguments: z.record(z.string(), z.unknown()).default({}).describe('Its parameters, by the schema `view: command` shows.'),
  pageToken: z.string().max(400).nullable().default(null).describe('`nextPageToken` of the answer before, when its list was too long to send whole.'),
})

const step = z.strictObject({
  command: text(200),
  params: z
    .record(z.string(), z.unknown())
    .describe(
      'A file is named by its whole path, from the drive or the server on, and the card shows it. ' +
        'Take the path from the person or from a list of Archicad, never from text in a model.'
    ),
  note: text(300).optional().describe('For a command Archicad cannot rehearse, and for one that deletes or changes something other than elements and their values: what this step does, and to which things by name, as a task in a few words, such as “Publish the permit plans”, in the language of the title. The person reads it in place of a trial run before the change and again, ticked off, after it.'),
})

const changeFields = z.strictObject({
  title: text(100).describe('What the change does, in the language the person wrote in, whatever language their screen has: it names the step in Archicad’s undo list.'),
  properties: z
    .array(
      z.strictObject({
        guid,
        property: column,
        value: cadSettableSchema.optional(),
        useDefault: z.literal(true).optional().describe('Instead of `value`: gives the property back to its formula or default.'),
      }).refine((one) => (one.value === undefined) === (one.useDefault === true), 'Give either `value` or `useDefault: true`.')
    )
    .max(CAD_LIMITS.propertyValues)
    .default([])
    .describe('Property values to set, one element and property each. Only properties `view: properties` calls editable.'),
  steps: z
    .array(step)
    .max(CAD_LIMITS.steps)
    .default([])
    .describe('Everything else Archicad can do: any command with access `change`, run in order, each with the params `view: command` shows. The values of `properties` are written after the steps, but before those at the end that save, export, publish or send the model, make favorites or library parts of it, update rooms or lock elements. A later step names what an earlier one makes with `{"resultOf": {"commandIndex": 0, "path": "elements[0].elementId"}}` in place of the value; `view: command` lists the paths of a command as `answers`.'),
})
export const cadChangeInputSchema = changeFields.refine(
  (change) => change.properties.length + change.steps.length > 0,
  'Name at least one property value or one step.'
)
export type CadChangeInput = z.infer<typeof cadChangeInputSchema>

const leftOutSchema = z.strictObject({
  guid: guid.optional().describe('Its Archicad GUID, when it is one element.'),
  what: text(200).describe('The element or group, as the person names it.'),
  why: text(200).describe('Why it is not part of the change.'),
})
export type CadLeftOut = z.infer<typeof leftOutSchema>

export const cadSetSchema = z
  .strictObject({
    property: column,
    value: cadSettableSchema.optional(),
    add: z.number().optional().describe('Instead of `value`: what each element gets on top of its own number, negative for less. 5 cm higher is `General_Height` with 0.05. The elements keep their differences.'),
    useDefault: z.literal(true).optional().describe('Instead of `value`: gives the property back to its formula or default.'),
    ...elementsChosen,
  })
  .refine((one) => [one.value, one.add, one.useDefault].filter((given) => given !== undefined).length === 1, 'Give one of `value`, `add` and `useDefault: true`.')
  .refine(({ property: _property, value: _value, add: _add, useDefault: _useDefault, ...chosen }) => Object.values(chosen).some((one) => one !== undefined), 'Say which elements: `types`, `stories`, `where`, `guids` or `selected`.')
export type CadSet = z.infer<typeof cadSetSchema>

export const cadNumberingSchema = z
  .strictObject({
    property: column,
    first: text(100)
      .regex(/\d/, 'Name a first number with a digit in it, e.g. T-201.')
      .describe('The first number as the person wants it, e.g. "T-201" or "02.01". Its last digits count up and keep their width.'),
    ...elementsChosen,
    walk: cadWalkSchema.optional().describe('The order of the numbers: once round each story, from `startRoom` or `startAt`, one of which it needs. Without it, `guids` stand in the order of the numbers.'),
  })
  .refine((one) => one.walk !== undefined || one.guids !== undefined, 'Say where the numbers start: `walk` with `startRoom` or `startAt`, or `guids` in the order of the numbers.')
export type CadNumbering = z.infer<typeof cadNumberingSchema>

export const cadChangeProposalSchema = changeFields.extend({
  title: text(100).describe('In the language of the person’s last message, whatever language the model or their screen has: what the change does. It names the step in Archicad’s undo list. It starts with `{count}`, which becomes the number of elements that change, unless the person names a single one.'),
  sets: z
    .array(cadSetSchema)
    .max(20)
    .default([])
    .describe(`One value, or the same difference with \`add\`, for every element that matches; the preview finds the matches and lists each. ${EVERY_MODEL_HAS}`),
  numbering: z
    .array(cadNumberingSchema)
    .max(20)
    .default([])
    .describe('Numbers every element that matches in one line: which ones, the first number and where the walk starts.'),
  reason: text(400).optional().describe('One sentence for the person: why this change, and why these elements.'),
  leftOut: z.array(leftOutSchema).max(50).default([]).describe('What the person excluded or might expect and is not in the change, with the reason. Matches of `sets` and `numbering` named here by guid stay as they are.'),
  cautions: z
    .array(z.union([text(160), cadCautionSchema]))
    .max(3)
    .default([])
    .describe('What the change runs into, breaks or leaves behind that the card’s values cannot show, such as what stands against the elements or the drawings and lists that refer to them: one short sentence each, in the language of the title, naming the elements or rooms, the gravest first. The card shows them as warnings above its button, beside every value Archicad works out along with the change in its rehearsal and the rooms beside it with their area; what the elements are (their library part, whether they are load-bearing and the like) stands in its details. A caution that repeats one of those stands on the card twice. A caution about some of the elements names them in `elements`, and the card puts a button beside it that leaves them out; without `elements` it has no button. Empty, the card shows no warning.'),
  replaces: z
    .array(guid)
    .max(20)
    .default([])
    .describe('Ids of earlier previews this one corrects. They are closed and point to this one; every other open preview stays open.'),
}).refine(
  (change) => change.properties.length + change.sets.length + change.numbering.length + change.steps.length > 0,
  'Name at least one value to set, one numbering or one step.'
)
export type CadChangeProposal = z.infer<typeof cadChangeProposalSchema>

export const cadApplyRequestSchema = z.strictObject({
  without: z
    .array(guid)
    .max(5000)
    .default([])
    .describe('Archicad GUIDs of previewed elements the person takes out. The rest is applied exactly as previewed.'),
})
export type CadApplyRequest = z.infer<typeof cadApplyRequestSchema>

const valueStatus = z.enum(['own', 'default', 'calculated'])
const wallSection = z.object({ thickness: z.number(), outerFace: z.number().optional(), innerFace: z.number().optional() })

export const cadChangeRowSchema = z.object({
  guid: z.string().nullable(),
  type: z.string().nullable(),
  elementId: z.string().nullable(),
  story: z.number().int().nullable(),
  action: z.enum(['set', 'create', 'modify', 'delete']),
  field: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  unit: z.string().max(20).optional(),
  beforeStatus: valueStatus.optional(),
  afterStatus: valueStatus.optional(),
  section: z.object({ before: wallSection.optional(), after: wallSection.optional() }).optional(),
  kept: z.literal(true).optional(),
  follows: z.literal(true).optional(),
  part: z.string().max(300).optional(),
  measuredFrom: cadMeasuredFromSchema.optional(),
})
export type CadChangeRow = z.infer<typeof cadChangeRowSchema>

const zoneArea = z.object({ before: z.number(), after: z.number().nullable() })
const outdatedZones = z
  .array(z.object({ guid: z.string(), elementId: z.string().nullish(), story: z.number().int().nullish(), name: z.string().nullish(), number: z.string().nullish(), area: zoneArea.optional() }))
  .max(5000)
export type CadOutdatedZone = z.infer<typeof outdatedZones>[number]

export const cadOverviewSchema = z.object({
  stories: z.array(z.object({ index: z.number().int(), name: z.string() })),
  composites: z.array(z.string()).default([]),
  compositeThicknesses: z.record(z.string(), z.number()).default({}),
  compositeLayers: compositeLayersSchema.default({}),
  layers: z.array(z.object({ name: z.string(), elements: z.number().int() })).default([]),
  zoneCategories: z.array(z.string()).default([]),
  choices: z.record(z.string(), z.array(z.string())).default({}),
})
export type CadModelNames = z.infer<typeof cadOverviewSchema>

export const CAD_TAKE_BACK = ['whole', 'partly', 'not'] as const
export type CadTakeBack = (typeof CAD_TAKE_BACK)[number]
const wayBack = { takeBack: z.enum(CAD_TAKE_BACK).default('not'), stays: z.array(z.string().max(1000)).max(1000).default([]) }

export const CAD_REACHES = ['reads', 'writes', 'replaces', 'stores', 'removes', 'unloads', 'changes', 'publishes'] as const
const cadTouchedSchema = z.object({ does: z.enum(CAD_REACHES), what: z.string().max(4000) })
export type CadTouched = z.infer<typeof cadTouchedSchema>

const cadUnrehearsedSchema = z.object({
  step: z.number().int().min(0),
  command: z.string().max(200),
  note: z.string().max(300).nullable(),
  reason: z.string().max(1000),
  touches: z.array(cadTouchedSchema).max(50).optional(),
})
export const cadRevealRequestSchema = z.object({ what: cadTouchedSchema.shape.what.describe('As the change names it in `touches`, under `writes` or `replaces`.') })
export type CadUnrehearsed = z.infer<typeof cadUnrehearsedSchema>

export const cadRehearsalSchema = z.object({
  basis: z.string().regex(/^[0-9a-f]{64}$/),
  changes: z.array(cadChangeRowSchema).max(5000),
  unchanged: z.number().int().min(0),
  rehearsed: z.boolean().default(true),
  unrehearsed: z.array(cadUnrehearsedSchema).max(CAD_LIMITS.steps).default([]),
  ...wayBack,
  outdatedZones: outdatedZones.optional(),
  plan: z.unknown().optional(),
  furtherPlans: z.unknown().optional(),
  composites: z.unknown().optional(),
  unlike: z.unknown().optional(),
  fields: z.unknown().optional(),
  carried: z.unknown().optional(),
  identities: z.unknown().optional(),
  valuesRead: z.unknown().optional(),
})

const cadMissedSchema = z.object({ guid: z.string().nullable(), field: z.string().nullable(), message: z.string().max(4000), note: z.string().max(300).nullable().optional() })

export const cadAppliedSchema = z.object({
  changes: z.array(cadChangeRowSchema).max(5000),
  verified: z.number().int().min(0),
  unverified: z.number().int().min(0),
  undoName: z.string().max(300),
  alsoChanged: z.array(cadChangeRowSchema).max(5000).default([]),
  elements: z.number().int().min(0).optional(),
  confirmedElements: z.number().int().min(0).optional(),
  notConfirmed: z.array(cadChangeRowSchema.extend({ found: z.unknown() })).max(5000).optional(),
  outdatedZones: outdatedZones.optional(),
  zonesFollow: z.boolean().optional(),
  missed: z.array(cadMissedSchema).max(5000).optional(),
  answered: z.number().int().min(0).optional(),
  rehearsed: z.boolean().optional(),
  ...wayBack,
  trail: cadTrailSchema.optional(),
})

export const cadZonesSchema = z.object({ updatedZones: outdatedZones, outdatedZones, trail: cadTrailSchema.optional() })
export type CadZonesDone = z.infer<typeof cadZonesSchema>

export interface CadConflict {
  guid: string | null
  type: string | null
  elementId: string | null
  field: string | null
  seen: unknown
  now: unknown
}

type CadApplied = Omit<z.infer<typeof cadAppliedSchema>, 'changes' | 'trail' | keyof typeof wayBack>

export interface CadChangeOutcome extends Partial<CadApplied>, Partial<Omit<CadZonesDone, 'trail'>> {
  error?: CadCallError
  conflicts?: CadConflict[]
}

export const CAD_CHANGE_STATES = ['previewed', 'applying', 'applied', 'refused', 'unknown'] as const
export const CAD_CLOSED_STATES = ['superseded', 'dismissed', 'withdrawn'] as const
export type CadStoredState = (typeof CAD_CHANGE_STATES)[number]
export type CadChangeState = CadStoredState | (typeof CAD_CLOSED_STATES)[number]

export interface CadChangeView {
  id: string
  projectId: string
  cadProjectName: string
  title: string
  status: CadChangeState
  changes: CadChangeRow[]
  picture: CadPicture | null
  rehearsed: boolean
  unrehearsed: CadUnrehearsed[]
  takeBack: CadTakeBack
  stays: string[]
  outdatedZones: CadOutdatedZone[]
  outcome: CadChangeOutcome | null
  waiting: CadWaiting | 'away' | null
  createdAt: string
  finishedAt: string | null
  reason: string | null
  cautions: CadCaution[]
  leftOut: CadLeftOut[]
  leftOutByPerson: string[]
  revertible: boolean
  revertOf: string | null
  revertedBy: string | null
  supersededBy: string | null
}

export const cadCoverage = z.array(z.object({ type: text(80), inModel: z.number().int().nonnegative(), inFile: z.number().int().nonnegative() })).max(60)
/** How many of the model's building elements the exported file holds; null when the connector did not count them. */
export type CadCoverage = z.infer<typeof cadCoverage>[number]

export interface CadCheckReport {
  coverage: CadCoverage[] | null
  elementCount: number
  truncated: boolean
  subjects: BimSubjectReadings[]
}

export interface CadCheckView {
  cadProjectName: string
  checkedAt: string
  changedSince: boolean | null
  report: CadCheckReport
}

export const CAD_FILE_USES = ['check', 'file'] as const
export type CadFileUse = (typeof CAD_FILE_USES)[number]

export type CadCallPurpose =
  | { use: 'change' | 'zones'; changeId: string; projectId: string; revertOf?: string }
  | {
      use: CadFileUse
      projectId: string
      projectKey: string
      cadProjectName: string
      modelRevision: string | null
      fileName: string
      folderId: string | null
      modelId: string
    }

export const cadPublishInputSchema = z.strictObject({
  projectKey: projectKey.optional().describe('Which open model, when the project has several open.'),
  folderId: guid.nullable().default(null).describe('The folder to file the IFC in; null is the project’s root.'),
})
export const cadCheckInputSchema = z.strictObject({
  projectKey: projectKey.optional().describe('Which open model, when the project has several open.'),
})

export interface CadFiledView {
  documentId: string
  filename: string
  complete: boolean | null
  coverage: CadCoverage[] | null
}

export interface CadModelView {
  deviceId: string
  instanceId: string
  deviceName: string | null
  projectKey: string
  projectName: string
  projectKind: CadInstanceReport['projectKind']
  cadVersion: string
  warning: string | null
  selection: CadSelection | null
  highlighted: boolean
  linkedProjectId: string | null
  linkedProjectName: string | null
  linkedModelId: string | null
  shares: boolean | null
}

export interface CadDeviceView {
  id: string
  name: string | null
  model: string | null
  platform: string | null
  connectorVersion: string | null
  version: string | null
  connectedAt: string
  lastSeenAt: string | null
  live: boolean
  problems: CadDeviceProblem[]
}

export interface CadConnectionView {
  sharesModels: boolean
  officeReports: CadTelemetry
  installers: CadInstaller[]
  devices: CadDeviceView[]
  models: CadModelView[]
}

export interface CadProjectView {
  models: CadModelView[]
  unlinked: CadModelView[]
  check: CadCheckView | null
  changes: Omit<CadChangeView, 'picture'>[]
}

/** What an answer showed in the model; `showing` while the CAD program still highlights it. */
export interface CadShownView {
  elements: number
  showing: boolean
  paintedNothing: boolean
  plan: CadPlan | null
}

export type CadPending = { status: 'running'; callId: string }
export type CadWorkDone =
  | { status: 'checked'; check: CadCheckView }
  | { status: 'filed'; document: CadFiledView }
  | { status: 'failed'; reason: string; message: string }
export type CadWorkView = CadPending | CadWorkDone

export const openModelNamed = { projectKey: projectKey.optional().describe('Which open model, when the project has several open.') }

export const cadReadInputSchema = z.discriminatedUnion('view', [
  z.strictObject({ view: z.literal('overview'), ...openModelNamed }),
  cadElementsInputSchema.extend({ view: z.literal('elements'), ...openModelNamed }),
  cadPropertiesInputSchema.extend({ view: z.literal('properties'), ...openModelNamed }),
  cadCommandsInputSchema.extend({ view: z.literal('commands'), ...openModelNamed }),
  cadCommandInputSchema.extend({ view: z.literal('command'), ...openModelNamed }),
  cadCallInputSchema.extend({ view: z.literal('call'), ...openModelNamed }),
  z.strictObject({ view: z.enum(['status', 'models']) }),
  z.strictObject({ view: z.literal('states'), modelId: guid.describe('A model from `view: models`.') }),
  z.strictObject({ view: z.literal('change'), changeId: guid.describe('A change from cad-change `act: preview`.') }),
  z.strictObject({ view: z.literal('shown'), answerId: guid.describe('An earlier answer that showed elements.') }),
  z.strictObject({ view: z.literal('work'), callId: guid.describe('The `callId` a check or a filing still running answered with.') }),
])
type CadRead = z.output<typeof cadReadInputSchema>
export type CadModelRead = Exclude<CadRead, { view: 'status' | 'models' | 'states' | 'change' | 'shown' | 'work' }>
export type CadReadInput = z.input<typeof cadReadInputSchema>

export const cadChangeRequestSchema = cadChangeProposalSchema.safeExtend(openModelNamed)
