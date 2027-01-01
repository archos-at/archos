'use client'

import { useMemo, useState } from 'react'
import { askNewerOnServer } from '@/adapters/api/file-server-client'
import type { LinkedFolder, NewerOnServer } from '@/lib/file-server/wire'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'
import { isAway } from '../lib/place'
import { useLoaded } from './use-loaded'

const LOOK_EVERY_MS = 5 * 60_000
const NOTHING: readonly NewerOnServer[] = []
const NO_ANSWER = new Promise<never>(() => undefined)

interface LastSaid {
  projectId: string
  answer: readonly NewerOnServer[] | null
  documents: readonly NewerOnServer[]
}

export interface NewerNow {
  newer: ReadonlyMap<string, NewerOnServer>
  /** Whether a server answers that could hand over what is newer. */
  reachable: boolean
  /** Takes out the documents that were just brought up to date, before the server is asked again. */
  settle: (documentIds: ReadonlySet<string>) => void
}

/** The documents of the project that have something newer on the server. What was last said stands until the next answer, also while the server is away. */
export function useNewerOnServer(projectId: string, folders: readonly LinkedFolder[]): NewerNow {
  const generation = useDocumentsGeneration()
  const reached = folders.filter((folder) => !isAway(folder)).map(({ path }) => path)
  const { data } = useLoaded(
    JSON.stringify(['newer', projectId, generation, reached]),
    async (signal) => (reached.length > 0 ? (await askNewerOnServer(projectId, signal)).documents : NO_ANSWER),
    { everyMs: LOOK_EVERY_MS }
  )
  const [said, setSaid] = useState<LastSaid>({ projectId, answer: null, documents: NOTHING })
  if (said.projectId !== projectId || (data && data !== said.answer)) setSaid({ projectId, answer: data, documents: data ?? NOTHING })
  const documents = folders.length > 0 && said.projectId === projectId ? said.documents : NOTHING
  const newer = useMemo(() => new Map(documents.map((one) => [one.documentId, one])), [documents])
  const settle = (documentIds: ReadonlySet<string>): void => setSaid((now) => ({ ...now, documents: now.documents.filter(({ documentId }) => !documentIds.has(documentId)) }))
  return { newer, reachable: reached.length > 0, settle }
}
