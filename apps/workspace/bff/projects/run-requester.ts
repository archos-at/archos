import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { withTenant } from '@/lib/db/tenant-context'
import { admitPersonalShelfForTurn } from '@/lib/documents/personal-shelf-door'
import { OFFICE_SHELF, personalShelf, projectShelf, type DocumentShelf, type ShelfKind } from '@/lib/documents/shelf'

interface ShelfRun {
  scope: ShelfKind
  projectId: string | null
  requestedBy: string
}

export function shelfOfRun(run: ShelfRun): DocumentShelf | null {
  if (run.scope === 'project') return run.projectId ? projectShelf(run.projectId) : null
  return run.scope === 'office_shelf' ? OFFICE_SHELF : personalShelf(run.requestedBy)
}

/** Works a run as who asked for it: their own shelf is open to the job only where the run itself concerns it. */
export function asRunRequester<T>(session: AuthorizedSession, shelves: readonly (DocumentShelf | null)[], work: () => Promise<T>): Promise<T> {
  if (shelves.some((shelf) => shelf?.kind === 'personal' && shelf.userId === session.userId)) admitPersonalShelfForTurn(session)
  return withTenant({ organizationId: session.organizationId, userId: session.userId }, work)
}
