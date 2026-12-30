import { inviteSchema } from '@/lib/organizations/invitation-wire'
import type { AgentOperation } from '../operation'

export const organizationInvitationOperations = [
  {
    name: 'organization-invitation-list',
    domain: 'organization',
    summary: 'List the open invitations to the organization',
    description:
      'Everyone invited to the organization who has not joined yet, with role, expiry and the projects that open to them, plus what the caller ' +
      'may give: `roles` in the office and `projects` to add people to. Needs org:members:manage.',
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
      'every permission of. Refused with 409 `already-member` or `already-invited`. `project` opens ' +
      'one project to them with a role as soon as they join, also when their invitation is already open; no second mail goes ' +
      'out then. For somebody already in the office use access-change `act: member-add`. Needs org:members:manage. Returns `{ invitation }`. Sensitive: the organization ' +
      'switches it on for agents, and the person confirms every call.',
    method: 'POST',
    path: '/api/organization/invitations',
    body: inviteSchema,
    idempotent: false,
    sensitivity: 'access',
    load: () => import('@/app/api/organization/invitations/route'),
  },
] as const satisfies readonly AgentOperation[]
