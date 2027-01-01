'use client'

import { listLinkedFolders } from '@/adapters/api/file-server-client'
import type { LinkedFolder } from '@/lib/file-server/wire'
import type { ServerPlace } from '../lib/place'
import { useLoaded } from './use-loaded'
import { useOfficeEvents } from './use-office-events'

const READ_EVERY_MS = 60_000

export interface FoldersNow {
  folders: readonly LinkedFolder[]
  replace: (folders: readonly LinkedFolder[]) => void
}

/** The folders linked to a project, kept up to date while the page is open. */
export function useLinkedFolders(projectId: string, { folders: initial }: ServerPlace): FoldersNow {
  const { data, reload, replace } = useLoaded(`linked:${projectId}`, async (signal) => (await listLinkedFolders(projectId, signal)).folders as readonly LinkedFolder[], {
    initial,
    everyMs: READ_EVERY_MS,
  })
  useOfficeEvents(reload)
  return { folders: data ?? initial, replace }
}
