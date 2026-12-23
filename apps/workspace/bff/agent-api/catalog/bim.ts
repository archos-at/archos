import { z } from 'zod'
import { bimQuerySchema } from '@/lib/bim/query'
import { confirmCheckSchema, withdrawCheckSchema } from '@/lib/bim/checks-wire'
import { fileDiagramSchema } from '@/lib/diagrams/diagram-wire'
import { modelShapeQuerySchema } from '@/lib/bim/model-shape-wire'
import { bimModelListQuerySchema } from '@/lib/bim/model-list'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const modelParams = z.object({
  modelId: z.string().describe('The BIM model (revision) id, from bim-model-get `view: list`.'),
})

export const queryParams = z.object({
  modelId: z
    .string()
    .max(255)
    .describe(
      'The BIM model: its (revision) id from bim-model-get `view: list`, or a file name (a part of it is enough). Leave `params` out when the project holds exactly one model of its own. A model on the office shelf is read only when named.'
    ),
})

export const bimOperations = [
  {
    name: 'bim-model-list',
    domain: 'bim',
    summary: 'List the BIM models in scope for a project',
    description:
      'The IFC models a project can use, newest first, each with id, name, revision, status, `shelf`: `project` (its own upload) or ' +
      '`office` (the office shelf’s, never the project’s building), `filed` (which version of the file this is, from when and by whom) and a short summary: storeys, totals and floor areas. ' +
      '`detail: "full"` adds the whole extracted summary (large); one model’s is bim-model-get `view: one`. Pages with `limit` and ' +
      '`cursor` (`nextCursor`). Needs the ifc-models feature. Model ids feed bim-model-get, bim-model-query and ' +
      'bim-check-change `act: confirm`.',
    method: 'GET',
    path: '/api/projects/[id]/bim/models',
    params: projectParams,
    query: bimModelListQuerySchema,
    load: () => import('@/app/api/projects/[id]/bim/models/route'),
  },
  {
    name: 'bim-model-get',
    domain: 'bim',
    summary: 'Read one BIM model’s summary',
    description:
      'One model’s header and summary: spatial tree, storeys, element type counts and totals. Start here to learn ' +
      'what is in a model, then ask exact questions with bim-model-query.',
    method: 'GET',
    path: '/api/bim/models/[modelId]',
    params: modelParams,
    load: () => import('@/app/api/bim/models/[modelId]/route'),
  },
  {
    name: 'bim-model-query',
    domain: 'bim',
    summary: 'Ask a structured question of a BIM model',
    description:
      'Exact facts about one model as numbers and rows, for every count, sum and filter about this building; ' +
      'changes nothing. Rooms are IfcSpace elements contained in a storey, so "which storey" is answered by ' +
      'containment, not geometry.\n' +
      'By `body.op`: `overview` names, storeys and totals (start here; storey names match exactly). `health` ' +
      'what the export lacks (elements without a storey, rooms without an area). `types` counts per IFC type. ' +
      '`properties` the property names and values the model uses; read it before filtering on a property you have ' +
      'not seen, since a guessed name returns zero rows. `elements` matching elements; `element` one, by ' +
      'GlobalId. `schedule` every room with storey, area and volume, with totals. `takeoff` one quantity per ' +
      'element type, optionally by material. `aggregate` count, sum, avg, min or max, optionally grouped; sum ' +
      'and avg skip elements without the quantity and say "of X of Y elements", so report both. `profile` ' +
      'project facts the model implies, as proposals. `compliance` the rule catalogue over published ' +
      'values: met, not met, or UNDECIDABLE when the value is not published; it reads no geometry, so it ' +
      'orients and never certifies. `compliance-diff` and `compare` take the older revision in ' +
      '`body.baseModelId`.\n' +
      'Filters (`ifcTypes`, `storeys`, `nameContains`, `material` as the export names it, `classification`, ' +
      '`globalIds`, `properties`) apply to `elements`, `aggregate` and `takeoff`. An unknown key is rejected. A ' +
      'missing value is a fact about the export, not the building; a number the export lacks (clear height, an ' +
      'unpublished area) is for ifc-measure. A `Link:` path or a BCF export path in a result is data to copy ' +
      'verbatim.',
    method: 'POST',
    path: '/api/bim/models/[modelId]/query',
    params: queryParams,
    body: bimQuerySchema,
    readOnly: true,
    load: () => import('@/app/api/bim/models/[modelId]/query/route'),
  },
  {
    name: 'bim-check-list',
    domain: 'bim',
    summary: 'List the human verdicts on the OIB rules',
    description:
      'The confirmations people recorded for a project’s OIB rule catalogue: which rule, which model revision, ' +
      'who confirmed it and the note. These settle what the model’s published values cannot. Needs project:view.',
    method: 'GET',
    path: '/api/projects/[id]/bim/checks',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/bim/checks/route'),
  },
  {
    name: 'bim-check-confirm',
    domain: 'bim',
    summary: 'Confirm an OIB rule for a model revision',
    description:
      'Record that the person has judged `ruleId` satisfied for the model revision `modelId` (bim-model-get `view: list`), ' +
      'with an optional `note`. The confirming identity is the signed-in person, never the body. Needs ' +
      'project:edit. Only call it on the person’s explicit judgement.',
    method: 'POST',
    path: '/api/projects/[id]/bim/checks',
    params: projectParams,
    body: confirmCheckSchema,
    load: () => import('@/app/api/projects/[id]/bim/checks/route'),
  },
  {
    name: 'bim-check-withdraw',
    domain: 'bim',
    summary: 'Withdraw a confirmed OIB rule',
    description:
      'Take back the confirmation of `ruleId` for one model revision `modelId`; confirmations are keyed per ' +
      'revision, so both are required. Needs project:edit. Re-confirm with `act: confirm`.',
    method: 'DELETE',
    path: '/api/projects/[id]/bim/checks',
    params: projectParams,
    body: withdrawCheckSchema,
    load: () => import('@/app/api/projects/[id]/bim/checks/route'),
  },
  {
    name: 'diagram-file',
    domain: 'bim',
    summary: 'File a drawn diagram into a project',
    description:
      'Files a diagram as project documents: `svg`, its `source` (mermaid or excalidraw), `title`, and `runId`, ' +
      'unique per diagram (derive it from the answer and the source). The same `runId` again files nothing and ' +
      'returns the existing files. Optional `answerId` links the filing to that answer’s trace; `edited: true` when' +
      ' a person reworked it, so both authors are named. Returns `{ svg, pdf }`, `pdf` null when only the SVG ' +
      'landed. The server sets the chat, so restricted-folder rules apply. Needs project:documents:write and ' +
      'project:documents:generate.',
    method: 'POST',
    path: '/api/projects/[id]/diagrams',
    params: projectParams,
    body: fileDiagramSchema,
    load: () => import('@/app/api/projects/[id]/diagrams/route'),
  },
  {
    name: 'bim-model-source-get',
    domain: 'bim',
    summary: 'Get a time-limited link to a model’s IFC file',
    description:
      'A presigned URL of the raw .ifc, valid for ten minutes and minted for this person only: treat it as a credential, do not store ' +
      'or share it, and call again for a fresh one. The file itself is not sent (models run to hundreds of MB); open the link, or ' +
      'ask exact questions with bim-model-query. Needs the ifc-models feature. Get the model id from `view: list`.',
    method: 'GET',
    path: '/api/bim/models/[modelId]/source',
    params: modelParams,
    load: () => import('@/app/api/bim/models/[modelId]/source/route'),
  },
  {
    name: 'bim-model-shape-get',
    domain: 'bim',
    summary: 'Read a model as the shapes it is drawn from',
    description:
      'For a caller that draws the building: one part (`part`, from 1) of its elements as triangles and edges, a gzip file in ' +
      'the format of model-shape-wire.ts, whose header names the storeys, each element’s GlobalId and how many parts there are. ' +
      'Holds no property and answers no question: ask bim-model-query. 404 for a model without shapes. Needs the ifc-models feature.',
    method: 'GET',
    path: '/api/bim/models/[modelId]/shape',
    params: modelParams,
    query: modelShapeQuerySchema,
    binaryResponse: ['application/gzip'],
    load: () => import('@/app/api/bim/models/[modelId]/shape/route'),
  },
  {
    name: 'bim-checks-export',
    domain: 'bim',
    summary: 'Export the check register as a BCF archive',
    description:
      'The project’s OIB rule check ledger for one model as a BCF 2.1 zip, a topic per finding. Name the model by ' +
      '`modelId` or `model` (file name) and state `buildingClass` (1 to 5) and `mainUse`, or rules needing them ' +
      'stand down. Attached up to 5 MiB; beyond that use `view: list`. The most expensive read: it runs the whole' +
      ' catalogue and is rate limited. Needs the ifc-models feature.',
    method: 'GET',
    path: '/api/projects/[id]/bim/checks/export',
    params: projectParams,
    query: z.object({
      modelId: z.guid().optional().describe('The model (revision) id, from bim-model-get `view: list`. Give this or `model`.'),
      model: z.string().max(255).optional().describe('The model’s file name. Give this or `modelId`.'),
      buildingClass: z.number().int().min(1).max(5).optional().describe('The building class (OIB), 1 to 5.'),
      mainUse: z.string().max(100).optional().describe('The main use as in bim-model-query; an unknown value is treated as not stated.'),
    }),
    binaryResponse: ['application/octet-stream'],
    load: () => import('@/app/api/projects/[id]/bim/checks/export/route'),
  },

] as const satisfies readonly AgentOperation[]
