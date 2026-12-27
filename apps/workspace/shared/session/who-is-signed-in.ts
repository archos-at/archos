import { fetchUnheld } from './hold-signed-out-requests'

const SESSION_URL = '/api/user/session'

export type SignedInPerson = { userId: string; organizationId: string | null }
export type WhoIsSignedIn = SignedInPerson | 'without-organization' | 'nobody' | 'unknown'

export async function whoIsSignedIn(): Promise<WhoIsSignedIn> {
  try {
    const answer = await fetchUnheld(SESSION_URL, { cache: 'no-store' })
    if (answer.ok) return (await answer.json()) as SignedInPerson
    if (answer.status === 401) return 'nobody'
    return answer.status === 403 ? 'without-organization' : 'unknown'
  } catch {
    return 'unknown'
  }
}
