import { INVITATION_REFUSALS, type InvitationRefusal } from '@/lib/organizations/invitation-wire'
import { ApiRequestError } from './api-error'

export function invitationRefusalOf(error: unknown): InvitationRefusal | 'failed' {
  const reason = error instanceof ApiRequestError ? error.reason : null
  return INVITATION_REFUSALS.find((refusal) => refusal === reason) ?? 'failed'
}
