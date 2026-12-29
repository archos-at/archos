'use client'

import { useMemo } from 'react'
import { askNewerOnServer } from '@/adapters/api/file-server-client'
import type { LinkedFolder, NewerOnServer } from '@/lib/file-server/wire'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'
import { isAway } from '../lib/place'
import { useLoaded } from './use-loaded'

const LOOK_EVERY_MS = 5 * 60_000
const NOTHING: readonly NewerOnServer[] = []

/** The documents of the project that have something newer on the server, looked up once the page stands and again whenever its documents changed. */
export function useNewerOnServer(projectId: string, folders: readonly LinkedFolder[]): ReadonlyMap<string, NewerOnServer> {
  const generation = useDocumentsGeneration()
  const reachable = folders.filter((folder) => !isAway(folder)).map(({ path }) => path)
  const { data } = useLoaded(
    JSON.stringify(['newer', projectId, generation, reachable]),
    async (signal) => (reachable.length > 0 ? (await askNewerOnServer(projectId, signal)).documents : NOTHING),
    { everyMs: LOOK_EVERY_MS }
  )
  return useMemo(() => new Map((data ?? NOTHING).map((one) => [one.documentId, one])), [data])
}
