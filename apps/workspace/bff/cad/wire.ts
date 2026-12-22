import { z } from 'zod'

export const CAD_PROTOCOL = 1
export const CAD_LIMITS = {
  waitSeconds: 25,
  liveSeconds: 60,
  resultBytes: 2_000_000,
  rows: 500,
  steps: 25,
  propertyValues: 500,
} as const

export const CAD_CALL_KINDS = [
  'overview',
  'elements',
  'properties',
  'commands',
  'command',
  'call',
  'image',
  'rehearse',
  'apply',
  'show',
  'publish',
] as const
export type CadCallKind = (typeof CAD_CALL_KINDS)[number]

export const CAD_ERROR_CODES = ['drift', 'refused', 'invalid', 'archicad', 'unavailable', 'timeout', 'unlicensed', 'internal'] as const
export type CadErrorCode = (typeof CAD_ERROR_CODES)[number]

export const UNLICENSED_MESSAGE =
  'The CAD program runs in demo mode and does not export the entire model. Start it with a licence, then ask again. Nothing was exported.'

const text = (max: number) => z.string().trim().min(1).max(max)
const guid = z.guid()
const ifcGlobalId = z.string().regex(/^[0-9A-Za-z_$]{22}$/)
const projectKey = z.string().regex(/^[0-9a-f]{64}$/)
const cell = z.union([z.string(), z.number(), z.boolean(), z.null()])
const settable = z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string().max(400)).max(100)])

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

export const cadEnrollSchema = z.object({
  code: z.string().max(200),
  deviceName: text(120),
  platform: z.enum(['windows', 'macos', 'linux']),
  connectorVersion: text(40),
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
})
export type CadSyncRequest = z.infer<typeof cadSyncSchema>

export const cadResultSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('completed'), result: z.record(z.string(), z.unknown()) }),
  z.object({ outcome: z.literal('failed'), error: cadCallErrorSchema }),
])
export type CadResult = z.infer<typeof cadResultSchema>

const column = z.string().trim().min(1).max(200)
const rowsPage = {
  limit: z.number().int().min(1).max(CAD_LIMITS.rows).default(100).describe(`Rows to return, at most ${CAD_LIMITS.rows}.`),
  offset: z.number().int().min(0).default(0).describe('Rows to skip, for the next page.'),
}

export const cadElementsInputSchema = z.strictObject({
  types: z.array(text(60)).max(30).optional().describe('Archicad element types, e.g. Wall, Door, Window, Zone, Slab.'),
  stories: z.array(z.number().int()).max(100).optional().describe('Story indexes from `view: overview`.'),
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
    .describe('Conditions that must all hold. Numbers are SI: metres, square metres, cubic metres; angles in degrees.'),
  columns: z.array(column).max(30).optional().describe('Property keys to return, from `view: properties`.'),
  ...rowsPage,
})

export const cadPropertiesInputSchema = z.strictObject({
  search: z.string().trim().max(200).optional().describe('Part of a property name, in the language the office named it.'),
  limit: z.number().int().min(1).max(200).default(50),
})
export const cadCommandsInputSchema = z.strictObject({ keywords: z.array(text(60)).min(1).max(8).describe('English words, e.g. ["stairs"].') })
export const cadCommandInputSchema = z.strictObject({ name: text(200).describe('A command name from `view: commands`.') })
export const cadCallInputSchema = z.strictObject({
  name: text(200).describe('A command with access `read`, from `view: commands`.'),
  arguments: z.record(z.string(), z.unknown()).default({}).describe('Its parameters, by the schema `view: command` shows.'),
  pageToken: z.string().max(400).nullable().default(null).describe('`nextPageToken` of the page before.'),
})

export const cadChangeInputSchema = z
  .strictObject({
    title: text(100).describe('What the change does, in the person’s language: it names the step in Archicad’s undo list.'),
    properties: z
      .array(z.strictObject({ guid, property: column, value: settable }))
      .max(CAD_LIMITS.propertyValues)
      .default([])
      .describe('Property values to set, one element and property each. Only properties `view: properties` calls editable.'),
    steps: z
      .array(z.strictObject({ command: text(200), params: z.record(z.string(), z.unknown()) }))
      .max(CAD_LIMITS.steps)
      .default([])
      .describe('Archicad commands with access `change`, run in order, each with the params `view: command` shows.'),
  })
  .refine((change) => change.properties.length + change.steps.length > 0, 'Name at least one property value or one step.')
export type CadChangeInput = z.infer<typeof cadChangeInputSchema>

export const cadShowInputSchema = z.strictObject({
  mode: z.enum(['highlight', 'select', 'clear']).default('highlight'),
  groups: z
    .array(
      z.strictObject({
        color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#d92d20'),
        guids: z.array(guid).max(2000).default([]),
        ifcGlobalIds: z.array(ifcGlobalId).max(2000).default([]),
      })
    )
    .max(8)
    .default([])
    .describe('Elements by colour. `highlight` paints them and dims the rest, `select` selects them all, `clear` needs none.'),
  zoom: z.boolean().default(true),
})
export type CadShowInput = z.infer<typeof cadShowInputSchema>

export const cadChangeRowSchema = z.object({
  guid: z.string().nullable(),
  type: z.string().nullable(),
  elementId: z.string().nullable(),
  story: z.number().int().nullable(),
  action: z.enum(['set', 'create', 'modify', 'delete']),
  field: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
})
export type CadChangeRow = z.infer<typeof cadChangeRowSchema>

export const cadRehearsalSchema = z.object({
  basis: z.string().regex(/^[0-9a-f]{64}$/),
  changes: z.array(cadChangeRowSchema).max(5000),
  unchanged: z.number().int().min(0),
})

export const cadAppliedSchema = z.object({
  changes: z.array(cadChangeRowSchema).max(5000),
  verified: z.number().int().min(0),
  unverified: z.number().int().min(0),
  undoName: z.string().max(300),
})

export interface CadChangeOutcome {
  verified?: number
  unverified?: number
  undoName?: string
  error?: CadCallError
}

export const CAD_CHANGE_STATES = ['previewed', 'applying', 'applied', 'refused', 'unknown'] as const
export type CadChangeState = (typeof CAD_CHANGE_STATES)[number]

export interface CadChangeView {
  id: string
  projectId: string
  cadProjectName: string
  title: string
  status: CadChangeState
  changes: CadChangeRow[]
  outcome: CadChangeOutcome | null
  createdAt: string
  finishedAt: string | null
}

export interface CadFinding {
  globalId: string
  name: string | null
  storeyName: string | null
  reading: string
}

export interface CadCheckRule {
  ruleId: string
  source: string
  clause: string
  title: string
  threshold: string
  hint: string | null
  passed: number
  failed: number
  undecidable: number
  failures: CadFinding[]
  unknowns: CadFinding[]
}

export const cadCoverage = z.array(z.object({ type: text(80), inModel: z.number().int().nonnegative(), inFile: z.number().int().nonnegative() })).max(60)
/** How many of the model's building elements the exported file holds; null when the connector did not count them. */
export type CadCoverage = z.infer<typeof cadCoverage>[number]

export interface CadCheckReport {
  coverage: CadCoverage[] | null
  buildingClass: number | null
  mainUse: string | null
  elementCount: number
  truncated: boolean
  rulesNotApplicable: number
  rules: CadCheckRule[]
  missing: { path: string; elements: number }[]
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
  | { use: 'change'; changeId: string; projectId: string }
  | {
      use: CadFileUse
      projectId: string
      projectKey: string
      cadProjectName: string
      modelRevision: string | null
      fileName: string
      folderId: string | null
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
  linkedProjectId: string | null
  linkedProjectName: string | null
}

export interface CadDeviceView {
  id: string
  name: string | null
  platform: string | null
  connectorVersion: string | null
  connectedAt: string
  lastSeenAt: string | null
  live: boolean
  problems: CadDeviceProblem[]
}

export interface CadConnectionView {
  devices: CadDeviceView[]
  models: CadModelView[]
}

export const cadCodeSchema = z.object({ code: z.string(), expiresAt: z.string() })
export type CadCode = z.infer<typeof cadCodeSchema>

export const cadLinkSchema = z.strictObject({ projectKey: projectKey.describe('The open model’s key, from the project’s CAD view.') })

export interface CadProjectView {
  models: CadModelView[]
  unlinked: CadModelView[]
  check: CadCheckView | null
  changes: CadChangeView[]
}

/** What an answer showed in the model; `showing` while the CAD program still highlights it. */
export interface CadShownView {
  elements: number
  showing: boolean
}

export interface CadPending {
  status: 'running'
  callId: string
}
export type CadWorkDone =
  | { status: 'checked'; check: CadCheckView }
  | { status: 'filed'; document: CadFiledView }
  | { status: 'failed'; reason: string; message: string }
export type CadWorkView = CadPending | CadWorkDone

export interface CadPropertyColumn {
  key: string
  type: string
  unit: string | null
  editable: boolean
}

export interface CadElementRow {
  guid: string
  type: string
  elementId: string | null
  story: number | null
  values: Record<string, unknown>
}

export interface CadOverview {
  projectName: string
  stories: { index: number; name: string; elevation: number }[]
  elementCounts: Record<string, number>
  selection: { count: number; rows: CadElementRow[] }
}

export interface CadElements {
  rows: CadElementRow[]
  total: number
  columns: CadPropertyColumn[]
  unknownColumns: string[]
}

const model = { projectKey: projectKey.optional().describe('Which open model, when the project has several open.') }

export const cadReadInputSchema = z.discriminatedUnion('view', [
  z.strictObject({ view: z.literal('overview'), ...model }),
  cadElementsInputSchema.extend({ view: z.literal('elements'), ...model }),
  cadPropertiesInputSchema.extend({ view: z.literal('properties'), ...model }),
  cadCommandsInputSchema.extend({ view: z.literal('commands'), ...model }),
  cadCommandInputSchema.extend({ view: z.literal('command'), ...model }),
  cadCallInputSchema.extend({ view: z.literal('call'), ...model }),
  z.strictObject({ view: z.literal('status') }),
  z.strictObject({ view: z.literal('change'), changeId: guid.describe('A change from cad-change `act: preview`.') }),
  z.strictObject({ view: z.literal('shown'), answerId: guid.describe('An earlier answer that showed elements.') }),
  z.strictObject({ view: z.literal('work'), callId: guid.describe('The `callId` a check or a filing still running answered with.') }),
])
type CadRead = z.output<typeof cadReadInputSchema>
export type CadModelRead = Exclude<CadRead, { view: 'status' | 'change' | 'shown' | 'work' }>
export type CadReadInput = z.input<typeof cadReadInputSchema>

export const cadChangeRequestSchema = cadChangeInputSchema.safeExtend(model)
export const cadShowRequestSchema = cadShowInputSchema.extend({
  ...model,
  again: guid.optional().describe('An earlier answer: shows what it showed; `groups` then stay empty.'),
})
export type CadShowRequest = z.output<typeof cadShowRequestSchema>
