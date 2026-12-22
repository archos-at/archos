import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import type { ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import type { ExtractableDocument } from '@/lib/project-experience/readable-files'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { unreadableReason } from './source-documents'
import type { IntakeStart } from './types'

/** What a person needs to start before anything is confirmed; nothing once the setup is over. */
export async function intakeStart(
  session: AuthorizedSession,
  row: Pick<ProjectIntakeRow, 'projectId' | 'status' | 'mode'>,
  documents: readonly Pick<ExtractableDocument, 'status' | 'pagesNotRead' | 'fileName' | 'documentType' | 'tags'>[]
): Promise<IntakeStart | undefined> {
  if (row.status === 'completed' || row.mode === 'closing') return undefined
  const starters = await bestEffort('first questions of the setup', () => getProjectStarters(session, row.projectId))
  return {
    starters: starters ?? [],
    unreadableDocuments: documents.filter((document) => unreadableReason(document) === 'failed').length,
  }
}
