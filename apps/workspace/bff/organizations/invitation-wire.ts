import { z } from 'zod'
import { locales } from '@/i18n/config'
import { PROJECT_MEMBER_ROLES } from '@/lib/projects/participants-client'

export const DEFAULT_INVITATION_ROLE = 'member'

const DAYS_AN_EXPIRED_INVITATION_CAN_BE_SENT_AGAIN = 30

export function isExpiredForGood({ state, expiresAt }: { state: string; expiresAt: string | Date }): boolean {
  const keptUntil = new Date(expiresAt).getTime() + DAYS_AN_EXPIRED_INVITATION_CAN_BE_SENT_AGAIN * 24 * 60 * 60 * 1000
  return state === 'expired' && keptUntil < Date.now()
}

export const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    roleSlug: z.string().trim().min(1).max(100).optional().describe(`The role in the office; ${DEFAULT_INVITATION_ROLE} when left out.`),
    locale: z.enum(locales).optional().describe('The language of the mail; the office’s own when left out.'),
    project: z
      .object({ id: z.uuid(), roleSlug: z.enum(PROJECT_MEMBER_ROLES) })
      .strict()
      .optional()
      .describe('A project that opens to them with this role as soon as they join.'),
  })
  .strict()
export type InviteInput = z.infer<typeof inviteSchema>

export const INVITATION_REFUSALS = ['project-address', 'already-member', 'already-invited', 'invited-with-another-role', 'unknown-role', 'role-exceeds-own', 'no-longer-open'] as const
export type InvitationRefusal = (typeof INVITATION_REFUSALS)[number]

export const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  roleSlug: z.string().nullable(),
  expiresAt: z.string(),
  expired: z.boolean(),
  /** What opens when they join, as far as the reader may see the project. */
  projects: z.array(z.object({ id: z.string(), name: z.string(), roleSlug: z.enum(PROJECT_MEMBER_ROLES) })),
})
export type OrganizationInvitation = z.infer<typeof invitationSchema>

export const invitationListSchema = z.object({
  invitations: z.array(invitationSchema),
  /** The roles the reader may give, by slug; nobody gives more than they hold. */
  roles: z.array(z.object({ slug: z.string(), name: z.string() })),
  /** The projects the reader may give roles in. */
  projects: z.array(z.object({ id: z.string(), name: z.string() })),
})
export type InvitationList = z.infer<typeof invitationListSchema>
