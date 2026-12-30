import {
  invitationListSchema,
  invitationSchema,
  type InvitationList,
  type InviteInput,
  type OrganizationInvitation,
} from '@/lib/organizations/invitation-wire'
import { refusalOf } from './api-error'

const INVITATIONS = '/api/organization/invitations'

export async function listInvitations(): Promise<InvitationList> {
  const response = await fetch(INVITATIONS)
  if (!response.ok) throw await refusalOf(response, 'Invitation request failed')
  return invitationListSchema.parse(await response.json())
}

export async function resendInvitation(id: string): Promise<void> {
  const response = await fetch(`${INVITATIONS}/${encodeURIComponent(id)}/resend`, { method: 'POST' })
  if (!response.ok) throw await refusalOf(response, 'Invitation request failed')
}

export async function withdrawInvitation(id: string): Promise<void> {
  const response = await fetch(`${INVITATIONS}/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!response.ok) throw await refusalOf(response, 'Invitation request failed')
}

export async function sendInvitation(input: Omit<InviteInput, 'roleSlug'> & { roleSlug?: string }): Promise<OrganizationInvitation> {
  const response = await fetch(INVITATIONS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) throw await refusalOf(response, 'Invitation request failed')
  return invitationSchema.parse(((await response.json()) as { invitation: unknown }).invitation)
}
