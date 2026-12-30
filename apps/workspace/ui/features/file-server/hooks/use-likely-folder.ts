'use client'

import { listFileServers, listFoldersToLink } from '@/adapters/api/file-server-client'
import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'
import { suggestedFor } from '../lib/matching'
import { listGroups } from './use-folders-to-link'
import { useLoaded } from './use-loaded'

export interface LikelyFolder {
  server: Pick<FileServerView, 'id' | 'name'>
  folder: FolderToLink
}

const STILL_TRUE_MS = 5 * 60_000
const found = new Map<string, { likely: LikelyFolder | null; at: number }>()

export const forgetLikelyFolders = (): void => found.clear()

async function lookFor(projectId: string, signal: AbortSignal): Promise<LikelyFolder | null> {
  const known = found.get(projectId)
  if (known && Date.now() - known.at < STILL_TRUE_MS) return known.likely
  const { servers } = await listFileServers(signal)
  const listed = await Promise.all(
    servers.filter(({ connected }) => connected).map(async ({ id, name }) => {
      const { groups } = await listGroups('', (path) => listFoldersToLink(id, path, signal))
      return groups.flatMap(({ folders }) => folders).map((folder) => ({ server: { id, name }, folder }))
    })
  )
  const all = listed.flat()
  const folder = suggestedFor(projectId, all.map((one) => one.folder))
  const likely = all.find((one) => one.folder === folder) ?? null
  found.set(projectId, { likely, at: Date.now() })
  return likely
}

/** The one folder on the office's servers that is this project's by all its name tells. Only an administrator can ask. */
export function useLikelyFolder(projectId: string): { likely: LikelyFolder | null; looking: boolean } {
  const { data, loading } = useLoaded(`likely:${projectId}`, async (signal) => ({ likely: await lookFor(projectId, signal) }))
  return { likely: data?.likely ?? null, looking: loading && data === null }
}
