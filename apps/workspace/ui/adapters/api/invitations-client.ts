import {
  invitationListSchema,
  invitationSchema,
  type InvitationList,
  type InviteInput,
  type OrganizationInvitation,
} from '@/lib/organizations/invitation-wire'
import { ApiRequestError } from './api-error'

const INVITATIONS = '/api/organization/invitations'

async function refused(response: Response): Promise<ApiRequestError> {
  const body = (await response.json().catch(() => null)) as { error?: string; details?: { reason?: string } } | null
  return new ApiRequestError(body?.error ?? `Invitation request failed: ${response.status}`, response.status, body?.details?.reason ?? null)
}

export async function listInvitations(): Promise<InvitationList> {
  const response = await fetch(INVITATIONS)
  if (!response.ok) throw await refused(response)
  return invitationListSchema.parse(await response.json())
}

export async function sendInvitation(input: Omit<InviteInput, 'roleSlug'> & { roleSlug?: string }): Promise<OrganizationInvitation> {
  const response = await fetch(INVITATIONS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!response.ok) throw await refused(response)
  return invitationSchema.parse(((await response.json()) as { invitation: unknown }).invitation)
}
