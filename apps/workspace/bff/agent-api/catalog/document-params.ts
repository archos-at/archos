import { z } from 'zod'

export const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

export const versionParams = documentParams.extend({
  versionId: z.string().describe('The version id, from document-version-get `view: list`.'),
})
