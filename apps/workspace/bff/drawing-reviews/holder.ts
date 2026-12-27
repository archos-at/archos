import { isAgentKind } from '@/lib/agent-kind'
import { sitePhotoProposalOf, type MarkSitePhotoView } from '@/lib/annotations/site-photo-verdicts'

/** An item as a stored record or as a view that was sent over the wire. */
export interface HeldItem {
  status: string
  kind?: string
  assigneeUserId: string | null
  sentAt?: Date | string | null
  createdBy?: string
  acceptedBy?: string | null
  authorKind?: string
  sitePhotos?: readonly MarkSitePhotoView[]
}

/** Who an item waits on: who it was sent back to once done, or who raised it once a site photo looks fixed, else who it is assigned to. A change waits on nobody. */
export function holderOf(item: HeldItem): string | null {
  if (item.status !== 'open' || item.kind === 'change') return null
  if (item.sentAt) return raiserOf(item)
  if (sitePhotoProposalOf({ status: item.status, canEdit: true, sitePhotos: item.sitePhotos })) return raiserOf(item) ?? item.assigneeUserId
  return item.assigneeUserId
}

/** Who raised an item: its author, or for a mark the agent proposed, who accepted it. */
export const raiserOf = (item: Pick<HeldItem, 'authorKind' | 'createdBy' | 'acceptedBy'>): string | null =>
  isAgentKind(item.authorKind) ? (item.acceptedBy ?? null) : (item.createdBy ?? null)
