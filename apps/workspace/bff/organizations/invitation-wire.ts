import { z } from 'zod'
import { locales } from '@/i18n/config'

export const DEFAULT_INVITATION_ROLE = 'member'

export const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    roleSlug: z.string().trim().min(1).max(100).default(DEFAULT_INVITATION_ROLE),
    locale: z.enum(locales).optional().describe('The language of the mail; the office’s own when left out.'),
  })
  .strict()
export type InviteInput = z.infer<typeof inviteSchema>

export const INVITATION_REFUSALS = ['already-member', 'already-invited', 'unknown-role', 'role-exceeds-own'] as const
export type InvitationRefusal = (typeof INVITATION_REFUSALS)[number]

export const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  roleSlug: z.string().nullable(),
  expiresAt: z.string(),
})
export type OrganizationInvitation = z.infer<typeof invitationSchema>

export const invitationListSchema = z.object({
  invitations: z.array(invitationSchema),
  /** The roles the reader may give, by slug; nobody gives more than they hold. */
  roles: z.array(z.object({ slug: z.string(), name: z.string() })),
})
export type InvitationList = z.infer<typeof invitationListSchema>
