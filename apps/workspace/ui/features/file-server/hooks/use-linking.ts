'use client'

import { useState } from 'react'
import { linkServerFolder } from '@/adapters/api/file-server-client'
import type { LinkToMake } from '../lib/matching'

const AT_ONCE = 4

export interface LinkingResult {
  linked: readonly LinkToMake[]
  failed: readonly LinkToMake[]
}

/** Sixty folders are sixty small requests, a few at a time. One that fails holds up none of the others. */
export async function linkAll(serverId: string, links: readonly LinkToMake[], onEach: () => void = () => undefined): Promise<LinkingResult> {
  const linked: LinkToMake[] = []
  const failed: LinkToMake[] = []
  const waiting = [...links]
  const work = async (): Promise<void> => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { folder, project } = next
      await linkServerFolder(project.id, { serverId, folder }).then(
        () => linked.push(next),
        () => failed.push(next)
      )
      onEach()
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, links.length) }, work))
  return { linked, failed }
}

export interface Linking {
  running: boolean
  failed: ReadonlySet<string>
  link: (links: readonly LinkToMake[]) => Promise<LinkingResult>
}

export function useLinking(serverId: string): Linking {
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const link = async (links: readonly LinkToMake[]): Promise<LinkingResult> => {
    setRunning(true)
    setFailed(new Set())
    const result = await linkAll(serverId, links)
    setFailed(new Set(result.failed.map(({ folder }) => folder)))
    setRunning(false)
    return result
  }
  return { running, failed, link }
}
