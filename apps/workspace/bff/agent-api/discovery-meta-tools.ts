import 'server-only'

import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { PRODUCT_NAME } from '@/lib/brand'
import { FRICTION_CATEGORIES } from './discovery-missing-report'
import { routeNamesOfRow } from './catalog/merged-routes'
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

export type MetaToolName = 'search-operations' | 'describe-operation' | 'call-operation' | 'report-missing-operation'

const SEARCH_SCOPE: Readonly<Record<AgentDoor, { area: string; example: string; operation: string }>> = {
  office: {
    area:
      'the ' + PRODUCT_NAME + ' workspace (projects, members, documents and their versions, review, the inbox, tasks, building-law ' +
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
  .filter(([, exposure]) => rowOfferedTo('turn', exposure) && exposure.shortcut === undefined && exposure.agentWrites === 'direct')
  .flatMap(([name]) => routeNamesOfRow(name))
  .sort()
  .join(', ')

export function metaToolsFor(principal: Pick<AgentPrincipal, 'credential' | 'door'>): Record<MetaToolName, MetaTool> {
  const inProduct = principal.credential === 'turn'
  const door = doorOfPrincipal(principal)
  const scope = SEARCH_SCOPE[door]
  const flatTools =
    inProduct || door !== 'office' ? '' : '; the agent read tools such as knowledge-search take their own arguments flat in `input` instead'
  const writes = inProduct
    ? 'Most writes come back "Proposed": nothing changed until the person accepts the card, so say in one sentence what is ' +
      `proposed, not that it is done. These apply at once and say what changed: ${DIRECT_DOOR_WRITES}. ` +
      'Two more operations run by name through call-operation: describe-operation with input { name } returns an operation\'s input schema that ' +
      'search did not hand over; report-missing-operation with input { description, category } counts a gap after two ' +
      'phrasings found nothing, or friction with an operation, without names or document contents.'
    : 'Destructive operations are marked in search and describe results; confirm those with the person first. Where one names ' +
      '`destructiveWhen`, only those values destroy something: run the others without asking.'
  const searchDescription = inProduct
    ? 'Finds workspace operations by plain words: projects and members, folders, document versions and review, the ' +
      'inbox and mail, tasks, conversations, skills, BIM checks and model lists, the office\'s base knowledge, the ' +
      'organization. Answers names, one line each, marked reads, writes or destroys; a clear match brings its ' +
      'description and input schema as `match`. Run one with call-operation. Reading, searching and measuring ' +
      'documents, laws and models is your own tools\' work; an operation that duplicates one is refused with that ' +
      'tool\'s name.'
    : `Find what can be done in ${scope.area} by plain words, ranked over each operation's name, summary and description. Start here. Answers ` +
      'operation names with one line each and whether each reads, writes or destroys; when one clearly matches, its ' +
      'description and input schema come with it as `match`. Then call-operation.'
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
        'One operation\'s description, annotations and input JSON Schema ({ params, query, body }), by the exact name ' +
        'search-operations returned. Call it before the first call of an operation whose input you do not know. An ' +
        'operation with variants (its `act`, `view` or `kind` picks one) lists them; pass variant to see one\'s input. An unknown ' +
        'name comes back with similar names. A very large input comes back as an outline; pass field to open one part.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: `An operation name, e.g. ${scope.operation}.` },
          field: {
            type: 'string',
            maxLength: 200,
            description: 'Dot path into the input schema, e.g. "body.files": returns just that part. For an outline\'s large fields.',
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
    'call-operation': {
      title: 'Call an operation',
      description:
        'Run one operation as the signed-in person, with that person\'s rights. `input` is { params, query, body } as ' +
        `describe-operation shows it (params: path ids; query: the query string; body: the JSON body)${flatTools}; ` +
        'an operation with variants also takes its `act`, `view` or `kind`, and `shelf` where a variant needs one, at the top of `input`. ' +
        'Input that does not fit comes back with the reason. A refusal names the reason and the next step; do not repeat ' +
        `the same call. ${writes}`,
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'An operation name from search-operations.' },
          input: { type: 'object', description: 'The operation\'s input, as describe-operation shows it.' },
        },
        required: ['name'],
        additionalProperties: false,
      },
      readOnly: false,
    },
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
