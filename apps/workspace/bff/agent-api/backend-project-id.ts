import type { JsonSchemaObject } from './backend-operations'

export type Reads = 'documents' | 'project' | 'law'

const WHOSE_PROJECT = 'from project-list. The person must be able to chat in it.'

const PROJECT_ID_SCHEMA = {
  type: 'string',
  description: `The project this call measures in, ${WHOSE_PROJECT}`,
} as const

const SHELF_PROJECT_ID_SCHEMA = {
  type: 'string',
  description:
    `The project whose documents this call also reaches, ${WHOSE_PROJECT} ` +
    'Without it: the person’s own shelf, the conversation’s own files, the office shelf and the shared building-law corpus.',
} as const

export function withProjectId(schema: JsonSchemaObject, reads: Reads): JsonSchemaObject {
  if (reads === 'law') return schema
  const required = reads === 'project'
  return {
    ...schema,
    properties: { projectId: required ? PROJECT_ID_SCHEMA : SHELF_PROJECT_ID_SCHEMA, ...schema.properties },
    required: [...(required ? ['projectId'] : []), ...(schema.required ?? [])],
  }
}
