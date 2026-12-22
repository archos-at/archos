import { fetchUnheld } from './hold-signed-out-requests'

const SESSION_URL = '/api/user/session'

export type Identity = { userId: string; organizationId: string | null }

let openedBy: Identity | null = null

export function pageOpenedBy(): Identity | null {
  return openedBy
}

export function setPageOpenedBy(identity: Identity | null): void {
  openedBy = identity
}

export async function whoIsSignedIn(): Promise<Identity | 'other' | 'nobody'> {
  const answer = await fetchUnheld(SESSION_URL, { cache: 'no-store' }).catch(() => null)
  if (answer?.ok) return (await answer.json()) as Identity
  return answer?.status === 403 ? 'other' : 'nobody'
}

export function isSamePerson(now: Identity | 'other' | 'nobody', expected: Identity): boolean {
  return typeof now === 'object' && now.userId === expected.userId && now.organizationId === expected.organizationId
}
