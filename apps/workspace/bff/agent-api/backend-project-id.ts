import type { JsonSchemaObject } from './backend-operations'

export interface ProjectNeed {
  readonly projectOptional?: true
  readonly projectOptionalForBase?: true
  readonly projectOptionalWithoutShelf?: true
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

const SEARCH_PROJECT_ID_SCHEMA = {
  type: 'string',
  description:
    'The project this call reads from, from project-list. The person must be able to chat in it. ' +
    'Optional with `shelf: "base"` (the shared building-law corpus) and with `shelf` omitted, which reads the office shelf and the shared corpus without it.',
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
  if (entry.projectOptionalWithoutShelf) return { schema: SEARCH_PROJECT_ID_SCHEMA, optional }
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
