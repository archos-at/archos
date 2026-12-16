export const SEARCH_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    total: { type: 'integer', description: 'How many operations matched; operations holds the best of them.' },
    operations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          summary: { type: 'string' },
          domain: { type: 'string' },
          readOnly: { type: 'boolean' },
          destructive: { type: 'boolean' },
          destructiveWhen: { type: 'string', description: 'Only these values of the discriminator are destructive; the rest are not.' },
          codeOnly: { type: 'boolean', description: 'True when the operation runs only from code mode (script-run).' },
          codeOnlyWhen: { type: 'string', description: 'These values of the discriminator run only from code mode (script-run).' },
        },
        required: ['name', 'summary', 'domain', 'readOnly', 'destructive'],
      },
    },
    next: { type: 'string', description: 'What to do next.' },
  },
  required: ['total', 'operations', 'next'],
} as const

export const DESCRIBE_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    domain: { type: 'string' },
    summary: { type: 'string' },
    description: { type: 'string' },
    annotations: { type: 'object', description: 'The MCP tool annotations: readOnlyHint, destructiveHint, idempotentHint, openWorldHint.' },
    destructiveWhen: { type: 'string', description: 'Only these values of the discriminator are destructive; the rest are not.' },
    sensitivity: { type: ['string', 'null'], description: 'Why a call needs the person’s confirmation, or null.' },
    answer: { type: 'string', description: 'The shape of what call-operation answers for it: where the value is, and what a script receives.' },
    inputSchema: {
      type: 'object',
      description: 'JSON Schema of the `input` call-operation takes; an outline of the large fields when layered, or the subtree at `field`.',
    },
    field: { type: 'string', description: 'Set when the request named a field: inputSchema is that part of the input.' },
    layered: { type: 'boolean', description: 'True when inputSchema is an outline: each large field names its own describe-operation call.' },
    tier: { type: 'string', enum: ['code'], description: 'Set when this operation or value runs only from code mode (script-run).' },
    codeOnly: { type: 'array', items: { type: 'string' }, description: 'The discriminator values that run only from code mode (script-run).' },
    runsFrom: { type: 'string', description: 'Where a code-mode operation or value runs.' },
  },
  required: ['name', 'domain', 'summary', 'description', 'annotations', 'sensitivity', 'answer', 'inputSchema'],
} as const

export const REPORT_OUTPUT_SCHEMA = {
  type: 'object',
  properties: { status: { type: 'string', enum: ['recorded'] } },
  required: ['status'],
} as const

export const META_OUTPUT_SCHEMAS = {
  'search-operations': SEARCH_OUTPUT_SCHEMA,
  'describe-operation': DESCRIBE_OUTPUT_SCHEMA,
  'report-missing-operation': REPORT_OUTPUT_SCHEMA,
} as const
