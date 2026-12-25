import 'server-only'
import { changeCachedOrRefuse } from '@/lib/cache'

/** One list for the whole deployment, read by the sweep alone. It holds ids, and each notice is sent inside its own organization. */
const KEY = 'upload-batches:owed-quarantine-notices'
const KEPT_MS = 24 * 60 * 60_000

export interface OwedQuarantineNotice {
  organizationId: string
  documentId: string
}

const without = (notices: readonly OwedQuarantineNotice[], taken: readonly OwedQuarantineNotice[]) =>
  notices.filter((notice) => !taken.some((other) => other.organizationId === notice.organizationId && other.documentId === notice.documentId))

const change = (next: (owed: OwedQuarantineNotice[]) => OwedQuarantineNotice[] | null) =>
  changeCachedOrRefuse<OwedQuarantineNotice[]>(KEY, KEPT_MS, (owed) => next(owed ?? []))

export async function oweQuarantineNotices(notices: readonly OwedQuarantineNotice[]): Promise<void> {
  await change((owed) => [...owed, ...without(notices, owed)])
}

export async function listOwedQuarantineNotices(): Promise<OwedQuarantineNotice[]> {
  return (await change(() => null)) ?? []
}

export async function quarantineNoticesSent(sent: readonly OwedQuarantineNotice[]): Promise<void> {
  await change((owed) => without(owed, sent))
}
