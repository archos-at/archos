import { z } from 'zod'
import { projectKey } from './wire'

const linkedKey = projectKey.describe('The open model’s key, from the project’s CAD view.')

export const cadLinkSchema = z.strictObject({ projectKey: linkedKey })

export const cadModelLinkSchema = z.strictObject({
  projectKey: linkedKey,
  sameModelAs: z
    .guid()
    .optional()
    .describe('The project’s model this is another copy of, from cad-read `view: models`; only when the person says so. Without it the model stands on its own.'),
  shares: z
    .boolean()
    .optional()
    .describe('The person’s own answer: whether the members of the project see its state. Leave it out until they have answered; then nothing reaches the project, and an answer they gave before for this project stays.'),
})

export const cadSharingSchema = z.strictObject({
  modelId: z.guid().describe('The project’s model, from cad-read `view: models`.'),
  paused: z.boolean().describe('`true` stops sending new states; what is in the project stays.'),
})

export const cadCopiesDeleteSchema = z.strictObject({
  modelId: z.guid().describe('The project’s model whose copies go, from cad-read `view: models`.'),
})

export const cadCodeSchema = z.object({ code: z.string(), expiresAt: z.string() })
export type CadCode = z.infer<typeof cadCodeSchema>
