import { z } from 'zod'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { guestLinkListQuerySchema, inviteGuestRequestSchema } from '@/lib/guest-review/wire'
import type { AgentOperation } from '../operation'

const documentParams = z.object({
  id: z.string().describe('The document id, from a project document listing or workspace-search.'),
})

export const reviewGuestOperations = [
  {
    name: 'review-guest-link-list',
    domain: 'review',
    summary: 'List the guest links of a drawing’s review',
    description:
      'Links of people outside the office to this sheet, newest first: guest, `state` (`active`, `expired`, `revoked`), ' +
      'end and last visit. Never the token.',
    method: 'GET',
    path: '/api/documents/[id]/review/guests',
    params: documentParams,
    query: guestLinkListQuerySchema,
    readOnly: true,
    load: () => import('@/app/api/documents/[id]/review/guests/route'),
  },
  {
    name: 'review-guest-invite',
    domain: 'review',
    summary: 'Invite a guest from outside the office into a drawing’s review by link',
    description:
      'A link for one guest to this sheet only; `email` finds a known guest again, `label` is their trade, `role` ' +
      '`responds` owes a response. They join the open round. `url` is the whole link, shown this once; it ends after ' +
      '`expiresInDays` (30, at most 90).',
    method: 'POST',
    path: '/api/documents/[id]/review/guests',
    params: documentParams,
    body: inviteGuestRequestSchema,
    idempotent: false,
    sensitivity: 'access',
    shownOnce: ['url'],
    feature: FEATURE_FLAGS.reviewInvites,
    load: () => import('@/app/api/documents/[id]/review/guests/route'),
  },
  {
    name: 'review-guest-link-revoke',
    domain: 'review',
    summary: 'End a guest’s link to a drawing’s review',
    description:
      'Revokes one link (id from people-list `of: review-guests`); the guest’s session ends at their next request, their items stay. ' +
      'One already revoked answers 404.',
    method: 'DELETE',
    path: '/api/documents/[id]/review/guests/[linkId]',
    params: documentParams.extend({ linkId: z.string() }),
    destructive: true,
    sensitivity: 'access',
    load: () => import('@/app/api/documents/[id]/review/guests/[linkId]/route'),
  },
] as const satisfies readonly AgentOperation[]
