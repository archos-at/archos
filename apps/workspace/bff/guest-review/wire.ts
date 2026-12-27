import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'

export const GUEST_ROLES = ['responds', 'follows'] as const
export type GuestRole = (typeof GUEST_ROLES)[number]

export const GUEST_LINK_DAYS = { default: 30, max: 90 } as const

export const inviteGuestRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().max(320).pipe(z.email()).nullable().optional(),
    company: z.string().trim().min(1).max(120).nullable().optional(),
    label: z.string().trim().min(1).max(40).nullable().optional(),
    role: z.enum(GUEST_ROLES),
    expiresInDays: z.number().int().min(1).max(GUEST_LINK_DAYS.max).default(GUEST_LINK_DAYS.default),
  })
  .strict()
export type InviteGuestRequest = z.input<typeof inviteGuestRequestSchema>

export const GUEST_LINK_STATES = ['active', 'expired', 'revoked'] as const
export type GuestLinkState = (typeof GUEST_LINK_STATES)[number]

export const guestLinkViewSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  guestId: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  company: z.string().nullable(),
  state: z.enum(GUEST_LINK_STATES),
  createdBy: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
})
export type GuestLinkView = z.infer<typeof guestLinkViewSchema>

export const guestLinkListQuerySchema = z.object({ ...pageQueryShape }).strict()
export type GuestLinkListQuery = z.infer<typeof guestLinkListQuerySchema>

export const guestLinkListResponseSchema = z.object({ links: z.array(guestLinkViewSchema), nextCursor: z.string().nullable() })
export type GuestLinkListResponse = z.infer<typeof guestLinkListResponseSchema>

export const inviteGuestResponseSchema = z.object({
  link: guestLinkViewSchema,
  /** The whole link, shown once: only its hash is kept. */
  url: z.string(),
  person: z.object({
    personId: z.string(),
    name: z.string(),
    role: z.enum(GUEST_ROLES),
    label: z.string().nullable(),
    external: z.literal(true),
  }),
  /** Whether the guest was added to the round already open on the sheet. */
  addedToRound: z.boolean(),
})
export type InviteGuestResponse = z.infer<typeof inviteGuestResponseSchema>

export const guestSessionViewSchema = z.object({
  guest: z.object({ id: z.string(), name: z.string(), label: z.string().nullable() }),
  document: z.object({ id: z.string(), name: z.string(), picture: z.boolean() }),
  reviewOpen: z.boolean(),
  expiresAt: z.string(),
})
export type GuestSessionView = z.infer<typeof guestSessionViewSchema>

export const linkTokenParamsSchema = z.object({ token: z.string().max(128) })
