import { z } from 'zod'

export const PLATFORM_DEFAULT_ID = 'platform-default'

export const INLINE_TEXT_MAX_BYTES = 32 * 1024

export const designSystemResolveQuerySchema = z.object({
  projectId: z
    .string()
    .trim()
    .guid('A project id must be a UUID.')
    .optional()
    .describe('The project, from project-list; omit for the office’s own.'),
})
export type DesignSystemResolveQuery = z.infer<typeof designSystemResolveQuerySchema>

export const designSystemParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe(`From design-system-resolve; the brand default is \`${PLATFORM_DEFAULT_ID}\`.`),
})

export const designSystemGetQuerySchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .optional()
    .describe('A `files[].path`: answers that file’s bytes instead.'),
})
export type DesignSystemGetQuery = z.infer<typeof designSystemGetQuerySchema>
