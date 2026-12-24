import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { draftWriter } from '@/lib/documents/draft-writer'
import { findOpenVersion } from '@/lib/documents/version-repository'
import { documentsLinkedIn } from './page-text'
import { passScreening, recordPageEdit, replacePageLinks } from './repository'
import { putIntoHistory } from './restore-version'
import { holdsOn } from './screening'
import { announceContent, isWikiPage, keptChanging, refusedAs, standingRefusal, WRITE_ATTEMPTS } from './service'
import { readWorkingCopy, storedText } from './working-copy'

async function wikiPageOf(session: AuthorizedSession, documentId: string): Promise<Document | null> {
  const document = await getAccessibleDocument(session, documentId, 'write')
  return (await isWikiPage(document)) ? document : null
}

/** Before a version from outside takes the page's place. True where something was typed that had not settled. */
export async function typedTextIntoHistory(session: AuthorizedSession, documentId: string, request?: Request): Promise<boolean> {
  const page = (await findOpenVersion(documentId, session.organizationId)) && (await wikiPageOf(session, documentId))
  if (!page) return false
  const writer = await draftWriter()
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const outcome = await readWorkingCopy(page, async (working) => {
      if (!working.draft) return 'nothing typed'
      const refusal = standingRefusal(working, writer)
      if (refusal) throw refusedAs(refusal)
      return (await putIntoHistory(session, working, request)) ? 'kept' : 'changed'
    })
    if (outcome !== 'changed') return outcome === 'kept'
  }
  throw keptChanging()
}

/** After it: what was typed in between would hide the new version and never settle over it. */
export async function showReplacedPage(session: AuthorizedSession, documentId: string, request?: Request): Promise<void> {
  const page = await wikiPageOf(session, documentId)
  if (!page) return
  await typedTextIntoHistory(session, documentId, request)
  const { organizationId } = session
  const { contentHash, draft, text } = await readWorkingCopy(page, async (working) => ({ ...working, text: await storedText(organizationId, working.fileId) }))
  if (!draft) {
    if ((await holdsOn(organizationId, text)).length === 0) await passScreening(documentId, organizationId, contentHash)
    await replacePageLinks(documentId, organizationId, documentsLinkedIn(text))
    await recordPageEdit({ documentId, organizationId, editedBy: session.userId, settlesAt: null, held: null })
  }
  announceContent(session, documentId, contentHash, (await draftWriter()).by !== 'person')
}
