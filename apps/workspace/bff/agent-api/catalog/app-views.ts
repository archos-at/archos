import { z } from 'zod'
import type { OperationName } from './index'
import type { BackendOperationName } from '../backend-operations'
import type { OperationInput } from '../dispatch'
import { MEASURE_SHAPES, measurePointsSchema } from '@/lib/annotations/measure-shapes'
import { PRODUCT_NAME } from '@/lib/brand'
import { keepRoomsRequestSchema } from '@/lib/drawing-tape/wire'

export const PROPOSAL_CARD_URI = 'ui://workspace/proposal-card'
export const PLAN_COMPARE_URI = 'ui://workspace/plan-compare'
export const ANSWER_EVIDENCE_URI = 'ui://workspace/answer-evidence'
export const OPEN_POINTS_URI = 'ui://workspace/open-points'
export const FILE_DROP_URI = 'ui://workspace/file-drop'
export const PLAN_MEASURE_URI = 'ui://workspace/plan-measure'
export const SITE_PLAN_URI = 'ui://workspace/site-plan'
export const MODEL_VIEW_URI = 'ui://workspace/model-view'

export const QUESTION_CARD_URI = 'ui://workspace/question-card'

export interface AppView {
  readonly uri: string
  readonly name: string
  readonly title: string
  readonly description: string
  readonly file: string
  readonly drawsResultOf: readonly (OperationName | BackendOperationName)[]
  readonly toolNote: string
  readonly sendsFilesToTheApp?: true
  readonly needsPresses?: true
}

export const APP_VIEWS = [
  {
    uri: PROPOSAL_CARD_URI,
    name: 'proposal-card',
    title: PRODUCT_NAME + ' proposal',
    description:
      PRODUCT_NAME + '’s card for each proposed change, drawn from the proposal-get or proposal-list result: what it would do, and Apply and Discard for the person.',
    file: 'proposal-card.html',
    drawsResultOf: ['proposal-get', 'proposal-list'],
    needsPresses: true,
    toolNote: 'shows each proposal as ' + PRODUCT_NAME + '’s card, where the person applies or discards it.',
  },
  {
    uri: PLAN_COMPARE_URI,
    name: 'plan-compare',
    title: 'Plan comparison',
    description: 'Two revisions of a sheet laid over each other, drawn from the document-revision-compare result, with each change marked.',
    file: 'plan-compare.html',
    drawsResultOf: ['document-revision-compare'],
    toolNote: 'lays both sheets over each other with the changes marked; the person swipes between them, zooms into a change and turns the page.',
  },
  {
    uri: ANSWER_EVIDENCE_URI,
    name: 'answer-evidence',
    title: PRODUCT_NAME + ' answer: sources and drawings',
    description:
      'What an answer rests on, drawn from the agent-ask-get or passage-check result: the answer with its citations, each passage marked on its page, what nothing backs, its confidence, diagrams and calculations.',
    file: 'answer-evidence.html',
    drawsResultOf: ['agent-ask-get', 'passage-check'],
    toolNote:
      'shows the person the answer with each citation opening the passage on its page, and what no source backs. An ask: wait for the answer with ' +
      'read-operation and call this tool once, after it is "completed". An answer of your own: call passage-check once with it and its quotes.',
  },
  {
    uri: OPEN_POINTS_URI,
    name: 'open-points',
    title: 'Open points',
    description: 'A project’s open points, drawn from the project-annotation-list result, each with the decisions the person may take on it.',
    file: 'open-points.html',
    drawsResultOf: ['project-annotation-list'],
    toolNote: 'shows the points as a list, where the person settles, accepts, dismisses or reopens each.',
  },
  {
    uri: FILE_DROP_URI,
    name: 'file-drop',
    title: 'File into the project',
    description: 'A project’s folders, drawn from the project-folder-list result, where the person drops files from their computer to file them.',
    file: 'file-drop.html',
    drawsResultOf: ['project-folder-list'],
    toolNote: 'lets the person drop files from their own computer into one of the folders. Call it when they want to bring files in.',
    sendsFilesToTheApp: true,
    needsPresses: true,
  },
  {
    uri: MODEL_VIEW_URI,
    name: 'model-view',
    title: 'Building model',
    description: 'The building in 3D, drawn from the bim-model-query result, with the elements, rooms or check values of the answer coloured in it.',
    file: 'model-view.html',
    drawsResultOf: ['bim-model-query'],
    toolNote:
      'shows the building in 3D with the elements the answer names coloured: `compliance` the values read and the elements that lack one, `elements` what matches, ' +
      '`schedule` the rooms with their areas. Read and count with read-operation; call this tool once, when the person should see where.',
  },
  {
    uri: PLAN_MEASURE_URI,
    name: 'plan-measure',
    title: 'Measured drawing',
    description: 'A page of a PDF drawing with what was measured drawn on it, from the document-measure result: a length, an area, every room against its stamp, or each symbol counted.',
    file: 'plan-measure.html',
    drawsResultOf: ['document-measure'],
    toolNote:
      'shows the drawing with the measured length, the rooms or the counted symbols outlined on it, where the person checks them and keeps them on the sheet. ' +
      'Find the points with read-operation; call this tool once, for the measurement your answer rests on.',
  },
  {
    uri: SITE_PLAN_URI,
    name: 'site-plan',
    title: 'Site plan',
    description: 'A site from a DXF drawing, drawn from the dxf-measure result: the parcel with its neighbours, its buildings, their setbacks and what remains buildable.',
    file: 'site-plan.html',
    drawsResultOf: ['dxf-measure'],
    toolNote:
      'draws the site with the parcel, its buildings, their setbacks and the buildable area, where the person opens a neighbour and tries another setback. ' +
      'Look the figures up and read with read-operation; call this tool once, for the parcel your answer is about.',
  },
  {
    uri: QUESTION_CARD_URI,
    name: 'question-card',
    title: 'Question to the person',
    description: 'Up to four questions, drawn from the ask-person input, which the person answers with one press or in their own words.',
    file: 'question-card.html',
    drawsResultOf: [],
    needsPresses: true,
    toolNote: 'shows the questions as a card.',
  },
] as const satisfies readonly AppView[]

export type AppViewName = (typeof APP_VIEWS)[number]['name']

const proposalIdArgument = z.guid().describe('The proposal id, from the result the card shows.')
const documentIdArgument = z.guid().describe('The document id, from the result the view shows.')

const modelIdArgument = z.guid().describe('The model id, from the result the view shows.')

export interface AppTool {
  readonly name: string
  readonly view: (typeof APP_VIEWS)[number]['uri']
  readonly operation: OperationName
  readonly title: string
  readonly description: string
  readonly input: z.ZodObject
  readonly places: Readonly<Record<string, `params.${string}` | `query.${string}` | `body.${string}`>>
  readonly sendsBody?: true
}

const DRAWS_A_MODEL = 'Read by the building model to draw itself, as bim-model-get `view: shape` does.'

const DRAWS_A_PAGE = {
  operation: 'document-page-picture-get',
  input: z
    .object({
      id: documentIdArgument,
      page: z.number().int().min(1),
      longSide: z.number().int().optional(),
    })
    .strict(),
  places: { id: 'params.id', page: 'params.page', longSide: 'query.longSide' },
} as const satisfies Pick<AppTool, 'operation' | 'input' | 'places'>

export const APP_TOOLS = [
  {
    name: 'proposal-card-apply',
    view: PROPOSAL_CARD_URI,
    operation: 'proposal-apply',
    title: 'Apply a proposal from its card',
    description:
      'Pressed by the person on the proposal card. Applies the proposal as the person, as proposal-change `act: apply` does (409 if it was decided already).',
    input: z
      .object({
        id: proposalIdArgument,
        memoryScope: z.enum(['project']).optional().describe('A note: keep it in the project memory only.'),
      })
      .strict(),
    places: { id: 'params.id', memoryScope: 'body.memoryScope' },
    sendsBody: true,
  },
  {
    name: 'proposal-card-dismiss',
    view: PROPOSAL_CARD_URI,
    operation: 'proposal-dismiss',
    title: 'Discard a proposal from its card',
    description:
      'Pressed by the person on the proposal card. Discards the proposal, as proposal-change `act: dismiss` does; nothing in the workspace changes.',
    input: z.object({ id: proposalIdArgument }).strict(),
    places: { id: 'params.id' },
  },
  {
    name: 'plan-compare-page',
    view: PLAN_COMPARE_URI,
    title: 'Draw one page of a compared sheet',
    description: 'Read by the plan comparison to draw a page, as document-get `view: page-picture` does.',
    ...DRAWS_A_PAGE,
  },
  {
    name: 'answer-evidence-page',
    view: ANSWER_EVIDENCE_URI,
    title: 'Draw the page a source cites',
    description: 'Read by the view of an answer to draw a cited page, as document-get `view: page-picture` does.',
    ...DRAWS_A_PAGE,
  },
  {
    name: 'answer-evidence-place',
    view: ANSWER_EVIDENCE_URI,
    operation: 'passage-check',
    title: 'Find where a cited passage stands on its page',
    description: 'Read by the view of an answer to mark a cited passage on its page, as document-find `mode: quotes` does.',
    input: z
      .object({ quotes: z.array(z.object({ documentId: documentIdArgument, page: z.number().int().min(1).optional(), quote: z.string().min(4).max(2_000) }).strict()).length(1) })
      .strict(),
    places: { quotes: 'body.quotes' },
  },
  {
    name: 'plan-compare-point',
    view: PLAN_COMPARE_URI,
    operation: 'annotation-create',
    title: 'Keep a change as an open point',
    description: 'Pressed by the person on a change in the plan comparison. Sets a point on the newer sheet with their words, as issue-change `act: create` does.',
    input: z
      .object({
        documentId: documentIdArgument,
        page: z.number().int().min(1),
        shape: z.literal('region'),
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        w: z.number().min(0).max(1),
        h: z.number().min(0).max(1),
        body: z.string().trim().min(1).max(2_000),
        proposed: z.literal(false),
      })
      .strict(),
    places: {
      documentId: 'params.id',
      page: 'body.page',
      shape: 'body.shape',
      x: 'body.x',
      y: 'body.y',
      w: 'body.w',
      h: 'body.h',
      body: 'body.body',
      proposed: 'body.proposed',
    },
  },
  {
    name: 'model-view-shape',
    view: MODEL_VIEW_URI,
    operation: 'bim-model-shape-get',
    title: 'Read a part of the building to draw',
    description: DRAWS_A_MODEL,
    input: z.object({ modelId: modelIdArgument, part: z.number().int().min(1) }).strict(),
    places: { modelId: 'params.modelId', part: 'query.part' },
  },
  {
    name: 'model-view-element',
    view: MODEL_VIEW_URI,
    operation: 'bim-model-query',
    title: 'Read the element the person picked',
    description: 'Read by the building model for the element the person picked, as bim-model-query `op: element` does.',
    input: z.object({ modelId: modelIdArgument, op: z.literal('element'), globalId: z.string().min(1).max(64) }).strict(),
    places: { modelId: 'params.modelId', op: 'body.op', globalId: 'body.globalId' },
  },
  {
    name: 'plan-measure-page',
    view: PLAN_MEASURE_URI,
    title: 'Draw the page that was measured',
    description: 'Read by the measured drawing to draw its page, as document-get `view: page-picture` does.',
    ...DRAWS_A_PAGE,
  },
  {
    name: 'plan-measure-keep',
    view: PLAN_MEASURE_URI,
    operation: 'annotation-create',
    title: 'Keep a measurement on the drawing',
    description: 'Pressed by the person on the measured drawing. Sets the measurement on the sheet, where the server measures it again, as issue-change `act: create` does.',
    input: z
      .object({
        documentId: documentIdArgument,
        page: z.number().int().min(1),
        shape: z.enum(MEASURE_SHAPES),
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        points: measurePointsSchema,
        body: z.string().trim().min(1).max(2_000),
        kind: z.literal('hint'),
        proposed: z.literal(false),
      })
      .strict(),
    places: {
      documentId: 'params.id',
      page: 'body.page',
      shape: 'body.shape',
      x: 'body.x',
      y: 'body.y',
      points: 'body.points',
      body: 'body.body',
      kind: 'body.kind',
      proposed: 'body.proposed',
    },
  },
  {
    name: 'plan-measure-keep-rooms',
    view: PLAN_MEASURE_URI,
    operation: 'document-rooms-keep',
    title: 'Keep the measured rooms on the drawing',
    description: 'Pressed by the person on the measured drawing. Keeps its rooms as measurements on the sheet, as drawing-change `act: rooms-keep` does.',
    input: z.object({ documentId: documentIdArgument, ...keepRoomsRequestSchema.shape }).strict(),
    places: { documentId: 'params.id', page: 'body.page', versionId: 'body.versionId', rooms: 'body.rooms' },
  },
  {
    name: 'open-points-page',
    view: OPEN_POINTS_URI,
    title: 'Draw the page a point stands on',
    description: 'Read by the list of open points to draw a point’s page, as document-get `view: page-picture` does.',
    ...DRAWS_A_PAGE,
  },
  {
    name: 'open-points-update',
    view: OPEN_POINTS_URI,
    operation: 'annotation-update',
    title: 'Decide a point from the list',
    description: 'Pressed by the person on the list of open points. Changes the point’s status with their note, as issue-change `act: update` does.',
    input: z
      .object({
        documentId: documentIdArgument,
        id: z.guid().describe('The annotation id, from the list.'),
        status: z.enum(['open', 'resolved', 'dismissed']),
        expectedStatus: z.enum(['proposed', 'open', 'resolved', 'dismissed']),
        note: z.string().trim().min(1),
      })
      .strict(),
    places: {
      documentId: 'params.id',
      id: 'params.annotationId',
      status: 'body.status',
      expectedStatus: 'body.expectedStatus',
      note: 'body.note',
    },
  },
  {
    name: 'file-drop-link',
    view: FILE_DROP_URI,
    operation: 'document-upload-link',
    title: 'Get the link a dropped file is sent to',
    description: 'Asked by the file drop for a file the person dropped, as document-upload `as: link` does.',
    input: z
      .object({
        name: z.string().trim().min(1).max(255),
        size: z.number().int().positive(),
        mimeType: z.string().trim().max(255).optional(),
      })
      .strict(),
    places: { name: 'body.name', size: 'body.size', mimeType: 'body.mimeType' },
  },
  {
    name: 'file-drop-file',
    view: FILE_DROP_URI,
    operation: 'document-upload',
    title: 'File a dropped file into the folder',
    description: 'Runs once a dropped file has been sent. Files it into the project folder the person chose, as document-upload `as: file` does.',
    input: z
      .object({
        projectId: z.guid(),
        folderId: z.guid().optional(),
        stagedFileId: z.guid(),
        name: z.string().trim().min(1).max(255),
        onConflict: z.enum(['replace', 'keep_both']).optional(),
      })
      .strict(),
    places: {
      projectId: 'body.fields.projectId',
      folderId: 'body.fields.folderId',
      stagedFileId: 'body.fields.stagedFileId',
      name: 'body.fields.name',
      onConflict: 'body.fields.onConflict',
    },
  },
] as const satisfies readonly AppTool[]

export type AppToolName = (typeof APP_TOOLS)[number]['name']

export function operationInputOf(tool: AppTool, args: Readonly<Record<string, unknown>>): OperationInput {
  const input: Record<string, unknown> = tool.sendsBody ? { body: {} } : {}
  for (const [argument, place] of Object.entries(tool.places)) {
    const value = args[argument]
    if (value === undefined) continue
    const path = place.split('.')
    const field = path.pop() as string
    let at = input
    for (const part of path) at = (at[part] ??= {}) as Record<string, unknown>
    at[field] = path[0] === 'params' ? String(value) : value
  }
  return input as OperationInput
}

export interface AppToolRefusal {
  readonly status: number
  readonly code?: string
  readonly details?: Readonly<Record<string, unknown>>
}
