import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { withTenant } from '@/lib/db/tenant-context'
import { admitPersonalShelfForTurn } from '@/lib/documents/personal-shelf-door'
import type { DocumentShelf } from '@/lib/documents/shelf'

export function asBinRequester<T>(session: AuthorizedSession, shelf: DocumentShelf | null, work: () => Promise<T>): Promise<T> {
  if (shelf?.kind === 'personal' && shelf.userId === session.userId) admitPersonalShelfForTurn(session)
  return withTenant({ organizationId: session.organizationId, userId: session.userId }, work)
}
