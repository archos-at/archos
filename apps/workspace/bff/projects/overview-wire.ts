import { z } from 'zod'

const PROJECT_OVERVIEW_PARTS = ['members'] as const
export type ProjectOverviewPart = (typeof PROJECT_OVERVIEW_PARTS)[number]

export const OVERVIEW_MEMBERS_SHOWN = 20

export const projectOverviewQuerySchema = z.object({
  include: z
    .array(z.enum(PROJECT_OVERVIEW_PARTS))
    .optional()
    .describe(
      `What to add, nothing by default. \`members\`: who is on the project, each with their role, the first ${OVERVIEW_MEMBERS_SHOWN} by name.`
    ),
})
