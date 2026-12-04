/** Who an item waits on: who it was sent back to once done, else who it is assigned to. A change waits on nobody. */
export function holderOf(record: {
  status: string
  kind: string
  assigneeUserId: string | null
  sentAt: Date | null
  createdBy: string
  acceptedBy: string | null
  authorKind: string
}): string | null {
  if (record.status !== 'open' || record.kind === 'change') return null
  if (record.sentAt) return raiserOf(record)
  return record.assigneeUserId
}

/** Who raised an item: its author, or for a mark the agent proposed, who accepted it. */
export const raiserOf = (record: { authorKind: string; createdBy: string; acceptedBy: string | null }): string | null =>
  record.authorKind === 'person' ? record.createdBy : record.acceptedBy
