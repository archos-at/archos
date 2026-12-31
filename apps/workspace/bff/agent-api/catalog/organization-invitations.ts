import { z } from 'zod'
import { inviteSchema } from '@/lib/organizations/invitation-wire'
import type { AgentOperation } from '../operation'

const invitationParams = z.object({
  id: z.string().describe('The invitation, from people-list `of: invitations`.'),
})

export const organizationInvitationOperations = [
  {
    name: 'organization-invitation-list',
    domain: 'organization',
    summary: 'List the open and lately expired invitations to the organization',
    description:
      'Everyone invited to the organization who has not joined yet, with role, expiry and the projects that open to them; one that ran out in the last 30 days is ' +
      '`expired`. Plus what the caller ' +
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
      'every permission of. Refused with 409 `already-member` or `already-invited`, and with 400 `project-address` for the mail address of a project. `project` opens ' +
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
  {
    name: 'organization-invitation-resend',
    domain: 'organization',
    summary: 'Send an invitation to the office again',
    description:
      'Mails an open invitation once more. An expired one is replaced by a new one with the same role and projects. Refused with 409 ' +
      '`no-longer-open` once accepted or withdrawn. Needs org:members:manage. Returns the `id` that is open now. Sensitive: the ' +
      'organization switches it on for agents, and the person confirms every call.',
    method: 'POST',
    path: '/api/organization/invitations/[id]/resend',
    params: invitationParams,
    idempotent: false,
    sensitivity: 'access',
    load: () => import('@/app/api/organization/invitations/[id]/resend/route'),
  },
  {
    name: 'organization-invitation-withdraw',
    domain: 'organization',
    summary: 'Withdraw an open invitation to the office',
    description:
      'The link in the mail stops working and no project opens. Refused with 409 `no-longer-open` once accepted, expired or withdrawn. ' +
      'Needs org:members:manage. Returns `{ id }`. Sensitive: the organization switches it on for agents, and the person confirms every call.',
    method: 'DELETE',
    path: '/api/organization/invitations/[id]',
    params: invitationParams,
    sensitivity: 'access',
    load: () => import('@/app/api/organization/invitations/[id]/route'),
  },
] as const satisfies readonly AgentOperation[]
