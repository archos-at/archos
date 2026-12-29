'use client'

import { copyOfServerFile, listServerFiles, type ServerEntry } from '@/adapters/api/file-server-client'
import { SERVER_MOUNT } from '@/lib/file-server/wire'
import { lastStep } from '../lib/address'
import { useLoaded } from './use-loaded'

const SHOWN = 3
const LOOKED_AT = 50

export interface FileElsewhere {
  /** Files of the same name in the linked folders, newest first. */
  named: readonly ServerEntry[]
  /** The document of the project that was copied from there. */
  copyId: string | null
}

const folded = (path: string): string => lastStep(path).normalize('NFC').toLowerCase()

/** Where a file may be that a link names and its folder no longer holds. Null while nobody knows. */
export function useFileElsewhere(projectId: string, path: string): FileElsewhere | null {
  const { data } = useLoaded(JSON.stringify(['elsewhere', projectId, path]), async (signal): Promise<FileElsewhere> => {
    const [named, copyId] = await Promise.all([
      listServerFiles(projectId, { path: SERVER_MOUNT, nameContains: lastStep(path), limit: LOOKED_AT }, signal).then(
        ({ entries }) => entries.filter((entry) => entry.kind === 'file' && folded(entry.path) === folded(path)).slice(0, SHOWN),
        () => []
      ),
      copyOfServerFile(projectId, path, signal).catch(() => null),
    ])
    return { named, copyId }
  })
  return data
}
