import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import type { ProjectOverviewReader } from './overview-query'

export async function projectOverviewReader(session: AuthorizedSession, projectId: string): Promise<ProjectOverviewReader> {
  return {
    hiddenFolderIds: await getHiddenFolderIds(session, projectId),
    reader: await shelfReaderFor(session, { scope: 'project', projectId }),
  }
}
