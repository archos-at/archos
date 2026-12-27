import 'server-only'
import { withTenant } from '@/lib/db/tenant-context'
import { mailThreadsOfDocuments } from '@/lib/mail-thread/document-threads'
import { isPage, type PageFacts } from './page-document'

/** The ids of those the office writes in. What a mail filed is Markdown as well, and stays a file. */
export async function wikiPagesAmong(organizationId: string, documents: readonly (PageFacts & { id: string })[]): Promise<Set<string>> {
  const written = documents.filter(isPage).map(({ id }) => id)
  if (written.length === 0) return new Set()
  const mails = await withTenant({ organizationId }, () => mailThreadsOfDocuments(organizationId, written))
  return new Set(written.filter((id) => !mails.has(id)))
}
