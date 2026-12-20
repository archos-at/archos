import { z } from 'zod'
import { createOrgMemorySchema } from '@/lib/organizations/organization-wire'
import { createMemorySchema } from './project-memory-wire'

export const supersedesContentField = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .describe(
    'The note this one corrects, quoted verbatim from the memory shown to you, without its [kind] tag and quotes: it is retired. Omit when the note adds something new.',
  )

export const agentProjectMemoryBodySchema = createMemorySchema
  .omit({ pinned: true })
  .extend({ supersedesContent: supersedesContentField.optional() })

export const agentOrganizationMemoryBodySchema = createOrgMemorySchema
  .omit({ pinned: true })
  .extend({ supersedesContent: supersedesContentField.optional() })
