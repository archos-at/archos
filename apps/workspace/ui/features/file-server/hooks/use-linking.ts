'use client'

import { useState } from 'react'
import { linkServerFolders } from '@/adapters/api/file-server-client'
import type { LinkToMake } from '../lib/matching'

export interface LinkingResult {
  linked: ReadonlySet<string>
  failed: ReadonlySet<string>
}

export interface Linking {
  running: boolean
  failed: ReadonlySet<string>
  link: (links: readonly LinkToMake[]) => Promise<LinkingResult>
}

const NOTHING: ReadonlySet<string> = new Set()
const foldersOf = (links: readonly { folder: string }[]): ReadonlySet<string> => new Set(links.map(({ folder }) => folder))

export function useLinking(serverId: string): Linking {
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState(NOTHING)
  const link = async (links: readonly LinkToMake[]): Promise<LinkingResult> => {
    setRunning(true)
    setFailed(NOTHING)
    const result = await linkServerFolders(serverId, links.map(({ folder, project }) => ({ projectId: project.id, folder }))).then(
      (answer) => ({ linked: foldersOf(answer.linked), failed: foldersOf(answer.failed) }),
      () => ({ linked: NOTHING, failed: foldersOf(links) })
    )
    setFailed(result.failed)
    setRunning(false)
    return result
  }
  return { running, failed, link }
}
