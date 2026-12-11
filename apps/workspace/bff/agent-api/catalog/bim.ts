import { z } from 'zod'
import { bimQuerySchema } from '@/lib/bim/query'
import { confirmCheckSchema, withdrawCheckSchema } from '@/lib/bim/checks-wire'
import { fileDiagramSchema } from '@/lib/diagrams/diagram-wire'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.string().describe('The project id, from project-list.') })
const modelParams = z.object({
  modelId: z.string().describe('The BIM model (revision) id, from bim-model-list.'),
})

export const bimOperations = [
  {
    name: 'bim-model-list',
    domain: 'bim',
    summary: 'List the BIM models in scope for a project',
    description:
      'The IFC models a project can use, each with id, name, revision and `shelf`: `project` (its own upload) or ' +
      '`office` (the office shelf’s, never the project’s building). Needs the ifc-models feature. Model ids feed bim-model-get, bim-model-query and ' +
      'bim-check-confirm.',
    method: 'GET',
    path: '/api/projects/[id]/bim/models',
    params: projectParams,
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
      'One deterministic query on one model, as numbers and rows, by `op`: overview, health, schedule, compliance, ' +
      'compliance-diff, profile, takeoff, compare, types, elements, element, properties, aggregate. Use it for ' +
      'every count, sum and filter; never estimate. Start with `overview` and copy storey names exactly; read ' +
      '`properties` before filtering on a property you have not seen. A missing value is about the export, not the ' +
      'building; compliance reads published values only and never says the building complies. A number the export ' +
      'lacks (clear height, sill height, an unpublished area): ifc-measure. Changes nothing. Model id: ' +
      'bim-model-list.',
    method: 'POST',
    path: '/api/bim/models/[modelId]/query',
    params: modelParams,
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
      'Record that the person has judged `ruleId` satisfied for the model revision `modelId` (bim-model-list), ' +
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
      'revision, so both are required. Needs project:edit. Re-confirm with bim-check-confirm.',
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
      'ask exact questions with bim-model-query. Needs the ifc-models feature. Get the model id from bim-model-list.',
    method: 'GET',
    path: '/api/bim/models/[modelId]/source',
    params: modelParams,
    load: () => import('@/app/api/bim/models/[modelId]/source/route'),
  },
  {
    name: 'bim-checks-export',
    domain: 'bim',
    summary: 'Export the check register as a BCF archive',
    description:
      'The project’s OIB rule check ledger for one model as a BCF 2.1 zip, a topic per finding. Name the model by ' +
      '`modelId` or `model` (file name) and state `buildingClass` (1 to 5) and `mainUse`, or rules needing them ' +
      'stand down. Attached up to 5 MiB; beyond that use bim-check-list. The most expensive read: it runs the whole' +
      ' catalogue and is rate limited. Needs the ifc-models feature.',
    method: 'GET',
    path: '/api/projects/[id]/bim/checks/export',
    params: projectParams,
    query: z.object({
      modelId: z.guid().optional().describe('The model (revision) id, from bim-model-list. Give this or `model`.'),
      model: z.string().max(255).optional().describe('The model’s file name. Give this or `modelId`.'),
      buildingClass: z.number().int().min(1).max(5).optional().describe('The building class (OIB), 1 to 5.'),
      mainUse: z.string().max(100).optional().describe('The main use as in bim-model-query; an unknown value is treated as not stated.'),
    }),
    binaryResponse: ['application/octet-stream'],
    load: () => import('@/app/api/projects/[id]/bim/checks/export/route'),
  },

] as const satisfies readonly AgentOperation[]
