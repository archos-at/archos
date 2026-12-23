import { z } from 'zod'
import { knowledgeContextSchema } from '@/lib/base-knowledge/context/wire'

export const turnContextRequestSchema = z.object({
  query: z.string().trim().max(2000).optional(),
  askedOnComputer: z.guid().optional().describe('The asker’s connected computer whose CAD program the question was typed in.'),
}).strict()

export const TURN_CONTEXT_PARTS = [
  'personalMemory',
  'proposalDecisions',
  'reviewDecisions',
  'folderDescriptions',
  'baseKnowledge',
] as const

export type TurnContextPart = (typeof TURN_CONTEXT_PARTS)[number]

export const turnContextResponseSchema = z.object({
  projectContext: z.string().nullable(),
  projectMemory: z.string().nullable(),
  standingProjectMemory: z.string().nullable(),
  officeMemory: z.string().nullable(),
  recalledMemory: z.string().nullable(),
  proposalDecisions: z.string().nullable(),
  reviewDecisions: z.string().nullable(),
  folderDescriptions: z.string().nullable(),
  officeFolderDescriptions: z.string().nullable(),
  orgInstructions: z.string().nullable(),
  personalMemory: z.string().nullable(),
  temporary: z.boolean(),
  drewOnOtherProjects: z.boolean(),
  referenceProjects: z.string().nullable(),
  workspace: z.string().nullable(),
  baseKnowledge: z.string().nullable(),
  baseKnowledgeLabels: z.array(z.record(z.string(), z.unknown())),
  knowledgeContext: knowledgeContextSchema,
  projectModels: z.object({ ifc: z.boolean(), dxf: z.boolean(), pdf: z.boolean() }).strict().nullable(),
  unavailable: z.array(z.enum(TURN_CONTEXT_PARTS)),
}).strict()

export const turnContextApiResponseSchema = z.object({ data: turnContextResponseSchema }).strict()

export type TurnContextRequest = z.infer<typeof turnContextRequestSchema>
export type TurnContextResponse = z.infer<typeof turnContextResponseSchema>
export type TurnContextApiResponse = z.infer<typeof turnContextApiResponseSchema>
