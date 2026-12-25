import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'
import { PROJECT_MEMBER_ROLES } from './participants-client'

export const addMemberSchema = z.object({
  organizationMembershipId: z.string().min(1),
  roleSlug: z.union([
    z.enum(PROJECT_MEMBER_ROLES),
    z.literal(''),
  ]),
})

export const listMembersQuerySchema = z.object({
  scope: z.enum(['members', 'organization']).optional(),
  ...pageQueryShape,
})
