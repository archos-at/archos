import 'server-only'

import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { PRODUCT_NAME } from '@/lib/brand'
import { FRICTION_CATEGORIES } from './discovery-missing-report'
import { routeNamesOfRow } from './catalog/merged-routes'
import { CLASS_TOOLS, type ClassTool } from './operation-class'
import { rowOfferedTo } from './exposure'
import { EXPOSURE, type Exposure } from './exposure.config'
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT, MAX_SEARCH_QUERY_LENGTH } from './discovery-search'
import { type AgentDoor, doorOfPrincipal, visibleDomains } from './policy'
import type { AgentPrincipal } from './principal'

export interface MetaTool {
  readonly title: string
  readonly description: string
  readonly inputSchema: JsonSchemaNode
  readonly readOnly: boolean
}

export type MetaToolName = 'search-operations' | 'describe-operation' | 'call-operation' | ClassTool | 'report-missing-operation'

/** Our own agent asks through cards, not through a client's permission prompts, so it keeps the one tool. */
export function takesOneCallTool(principal: Pick<AgentPrincipal, 'credential'>): boolean {
  return principal.credential === 'turn'
}

const CALL_INPUT: JsonSchemaNode = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'An operation name from search-operations.' },
    input: { type: 'object', description: 'The operation\'s input, as search-operations or describe-operation shows it.' },
  },
  required: ['name'],
  additionalProperties: false,
}

const CALL_FIELDS =
  'All fields stand at the top of `input`, as search-operations shows them, beside the `act`, `view` or `kind` of an ' +
  'operation with variants and the `shelf` where one is needed. Input that does not fit is not run: the refusal says why ' +
  'and, where it can, prints the corrected call to send as it stands. The answer is text; a line starting with More: is the ' +
  'call for the rest. Do not repeat a refused call unchanged.'

const OTHER_CLASS = 'A call that belongs to another tool is not run, and the answer prints the call that runs it.'

const CLASS_TEXT: Readonly<Record<ClassTool, { title: string; description: string }>> = {
  'read-operation': {
    title: 'Read with an operation',
    description: `Run one operation that only reads, as the signed-in person, with that person's rights: list, look up, search, measure. Nothing changes. ${OTHER_CLASS} ${CALL_FIELDS}`,
  },
  'change-operation': {
    title: 'Change with an operation',
    description:
      'Run one operation that adds or edits something, as the signed-in person, with that person\'s rights: create, edit, ' +
      `move, comment, file. An edit replaces what stood there. ${OTHER_CLASS} ${CALL_FIELDS}`,
  },
  'delete-operation': {
    title: 'Delete with an operation',
    description:
      'Run one operation that takes something away, replaces a whole content with no way back, or changes who may do ' +
      `what, as the signed-in person, with that person's rights. Some of it cannot be undone, so confirm it with the person first. ${OTHER_CLASS} ${CALL_FIELDS}`,
  },
}

const SEARCH_SCOPE: Readonly<Record<AgentDoor, { area: string; example: string; operation: string }>> = {
  office: {
    area:
      'the ' + PRODUCT_NAME + ' workspace (projects, members, documents and their versions, pages people write or take over from Notion, review, the inbox, tasks, building-law ' +
      'knowledge, BIM models)',
    example: 'add project member',
    operation: 'project-list',
  },
  platform: {
    area:
      'the ' + PRODUCT_NAME + ' platform console (organizations and their limits, fleet-wide models, reasoning, retrieval and pricing, ' +
      'the base knowledge corpus, platform skills, lessons, feedback and quality views, maintenance)',
    example: 'set default models',
    operation: 'platform-overview-get',
  },
}

const DIRECT_DOOR_WRITES = Object.entries(EXPOSURE as Readonly<Record<string, Exposure>>)
  .filter(([, exposure]) => rowOfferedTo('turn', exposure) && exposure.agentWrites === 'direct')
  .flatMap(([name]) => routeNamesOfRow(name))
  .sort()
  .join(', ')

export function metaToolsFor(principal: Pick<AgentPrincipal, 'credential' | 'door'>): Partial<Record<MetaToolName, MetaTool>> {
  const inProduct = takesOneCallTool(principal)
  const door = doorOfPrincipal(principal)
  const scope = SEARCH_SCOPE[door]
  const searchDescription = inProduct
    ? 'Finds workspace operations by plain words: projects and members, folders, document versions and review, the ' +
      'inbox and mail, tasks, conversations, skills, BIM checks and model lists, the office\'s base knowledge, the ' +
      'organization. Answers names, one line each with the input it takes, marked reads, writes or destroys; a clear match ' +
      'brings its description and input schema as `match`. Run one with call-operation. Reading a ' +
      'document\'s text and listing files is your own tools\' work; an operation that duplicates one is refused with that ' +
      'tool\'s name.'
    : `Find what can be done in ${scope.area} by plain words, ranked over each operation's name, summary and description. Start here. Answers ` +
      'operation names with one line each, the input each takes and whether it reads, writes or destroys; when one clearly ' +
      'matches, its description and input schema come with it as `match`. Then run it with the tool named under `call with`, with the input shown.'
  return {
    'search-operations': {
      title: 'Search operations',
      description: searchDescription,
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            maxLength: MAX_SEARCH_QUERY_LENGTH,
            description: `The goal in a few plain words, e.g. "${scope.example}". Empty lists everything, or a whole domain.`,
          },
          domain: { type: 'string', enum: [...visibleDomains(door)], description: 'Only operations of this area.' },
          limit: { type: 'integer', minimum: 1, maximum: MAX_SEARCH_LIMIT, description: `At most this many (default ${DEFAULT_SEARCH_LIMIT}).` },
          code: {
            type: 'boolean',
            description:
              'Also rank the rare values that run only from code mode (script-run), such as bulk and maintenance work. ' +
              'Default false; an exact operation name finds them anyway.',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
      readOnly: true,
    },
    'describe-operation': {
      title: 'Describe an operation',
      description:
        'One operation\'s description, annotations and input JSON Schema, by the exact name ' +
        'search-operations returned. Call it for a field you do not understand; search-operations already shows the input. An ' +
        'operation with variants (its `act`, `view` or `kind` picks one) lists them; pass variant to see one\'s input. An unknown ' +
        'name comes back with similar names. A very large input comes back as an outline; pass field to open one part.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: `An operation name, e.g. ${scope.operation}.` },
          field: {
            type: 'string',
            maxLength: 200,
            description: 'Dot path into the input schema, e.g. "files": returns just that part. For an outline\'s large fields.',
          },
          variant: {
            type: 'string',
            maxLength: 80,
            description: 'For an operation with variants, the value of its `act`, `view` or `kind` whose input to show, e.g. create.',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      readOnly: true,
    },
    ...(inProduct ? { 'call-operation': callOperationTool() } : classTools()),
    'report-missing-operation': {
      title: 'Report a missing operation',
      description:
        'Count a gap: the person wants something done in the workspace and search-operations found no operation for it with ' +
        'two different phrasings. Also for friction with an operation you did find: set category to tool_description, ' +
        'input_schema, error_message or result_shape when one was confusing. The ' + PRODUCT_NAME + ' team sees that a report was made ' +
        'and its category, never your words, so describe the goal or the confusion without names or document contents. ' +
        'For a gap, then tell the person it cannot be done here yet.',
      inputSchema: {
        type: 'object',
        properties: {
          description: { type: 'string', minLength: 1, maxLength: 2000, description: 'The goal that has no operation, or what was confusing.' },
          category: { type: 'string', enum: [...FRICTION_CATEGORIES], description: 'What the report is about (default missing_operation).' },
        },
        required: ['description'],
        additionalProperties: false,
      },
      readOnly: false,
    },
  }
}

function classTools(): Record<ClassTool, MetaTool> {
  const tool = (name: ClassTool): MetaTool => ({ ...CLASS_TEXT[name], inputSchema: CALL_INPUT, readOnly: name === CLASS_TOOLS.read })
  return { 'read-operation': tool('read-operation'), 'change-operation': tool('change-operation'), 'delete-operation': tool('delete-operation') }
}

/** Old name of the three tools: listed only for our own agent, else run when called. Drop after release 2026-W53. */
export function callOperationTool(): MetaTool {
  return {
    title: 'Call an operation',
    description:
      'Run one operation as the signed-in person, with that person\'s rights. ' + CALL_FIELDS + ' ' +
      'Most writes answer "Waits for the person": nothing changed until the person accepts the card, so say in one sentence what is ' +
      `proposed, not that it is done. These apply at once and say what changed: ${DIRECT_DOOR_WRITES}. ` +
      'Two more operations run by name through call-operation: describe-operation with input { name, variant } explains a field you do not ' +
      'understand, or the input of one variant where search lists only the choices; report-missing-operation with input { description, category } counts a gap after two ' +
      'phrasings found nothing, or friction with an operation, without names or document contents.',
    inputSchema: CALL_INPUT,
    readOnly: false,
  }
}
