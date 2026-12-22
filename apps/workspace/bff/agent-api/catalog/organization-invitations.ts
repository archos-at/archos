import { inviteSchema } from '@/lib/organizations/invitation-wire'
import type { AgentOperation } from '../operation'

export const organizationInvitationOperations = [
  {
    name: 'organization-invitation-list',
    domain: 'organization',
    summary: 'List the open invitations to the organization',
    description:
      'Everyone invited to the organization who has not joined yet, with role and expiry, and `roles`, the roles the caller ' +
      'may give. Needs org:members:manage.',
    method: 'GET',
    path: '/api/organization/invitations',
    load: () => import('@/app/api/organization/invitations/route'),
  },
  {
    name: 'organization-colleague-invite',
    domain: 'organization',
    summary: 'Invite a colleague to the office by mail, as a member of the organization',
    description:
      'Sends `email` an invitation to join the organization with `roleSlug` (`member` when left out), one the caller holds ' +
      'every permission of. Refused with 409 `already-member` or `already-invited`. A project role comes after they joined, ' +
      'with access-change `act: member-add`. Needs org:members:manage. Returns `{ invitation }`. Sensitive: the organization ' +
      'switches it on for agents, and the person confirms every call.',
    method: 'POST',
    path: '/api/organization/invitations',
    body: inviteSchema,
    idempotent: false,
    sensitivity: 'access',
    load: () => import('@/app/api/organization/invitations/route'),
  },
] as const satisfies readonly AgentOperation[]
