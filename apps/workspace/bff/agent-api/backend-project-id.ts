import type { JsonSchemaObject } from './backend-operations'

export interface ProjectNeed {
  readonly projectOptional?: true
  readonly projectOptionalForBase?: true
  readonly projectOptionalWith?: string
}

const PROJECT_ID_SCHEMA = {
  type: 'string',
  description:
    'The project this call reads from, from project-list. The person must be able to chat in it.',
} as const

const OPTIONAL_PROJECT_ID_SCHEMA = {
  type: 'string',
  description:
    'The project this call reads from, from project-list. The person must be able to chat in it. ' +
    'Optional only with `shelf: "base"`, the shared building-law corpus, which belongs to no project.',
} as const

const PROJECT_FILES_ID_SCHEMA = {
  type: 'string',
  description:
    'The project whose documents `/project/` holds, from project-list. The person must be able to chat in it. ' +
    'Without it there is no `/project/`, and the office shelf and the shared building-law corpus are read.',
} as const

function projectIdOf(entry: ProjectNeed): { readonly schema: object; readonly optional: boolean } {
  if (entry.projectOptional) return { schema: PROJECT_FILES_ID_SCHEMA, optional: true }
  const optional = entry.projectOptionalForBase === true || entry.projectOptionalWith !== undefined
  return { schema: optional ? OPTIONAL_PROJECT_ID_SCHEMA : PROJECT_ID_SCHEMA, optional }
}

export function withProjectId(schema: JsonSchemaObject, entry: ProjectNeed): JsonSchemaObject {
  const projectId = projectIdOf(entry)
  return {
    ...schema,
    properties: { projectId: projectId.schema, ...schema.properties },
    required: [...(projectId.optional ? [] : ['projectId']), ...(schema.required ?? [])],
  }
}
