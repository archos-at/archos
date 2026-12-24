import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { AgentEdit, DecidePageEdit, PageSaved, PageView } from '@/lib/pages/page-wire'
import { openingChanged } from '../../lib/page-openings'
import { openPageRefreshed, typedTextSaved } from './open-pages'
import { PageRequestError, pageClient } from './page-client'

async function decide(documentId: string, asked: DecidePageEdit): Promise<PageSaved> {
  await typedTextSaved(documentId)
  try {
    return await pageClient.decide(documentId, asked)
  } finally {
    await openPageRefreshed(documentId)
    openingChanged(documentId)
    notifyDocumentsChanged()
  }
}

/** Takes the page back to the text before the agent wrote, as long as it still says what was on screen, and answers how to bring the edit back. */
export async function undoAgentEdit({ id, contentHash }: Pick<PageView, 'id' | 'contentHash'>, { versionId }: AgentEdit): Promise<() => Promise<PageSaved>> {
  const undone = await decide(id, { act: 'undo', ifMatch: contentHash })
  return () => decide(id, { act: 'bring_back', versionId, ifMatch: undone.contentHash })
}

export const wasEditedSince = (error: unknown): boolean => error instanceof PageRequestError && error.status === 409
