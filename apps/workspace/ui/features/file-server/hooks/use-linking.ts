'use client'

import { useState } from 'react'
import { linkServerFolders } from '@/adapters/api/file-server-client'
import { createProject, listProjects } from '@/adapters/api/projects-client'
import { inTurns } from './use-folders-to-link'
import { isExisting, projectsToMake, type ExistingProject, type LinkToMake } from '../lib/matching'

export type LinkFailure = 'project' | 'link'

export interface LinkingResult {
  linked: ReadonlyMap<string, ExistingProject>
  failed: ReadonlyMap<string, LinkFailure>
  /** The projects that were made, also for folders that could then not be linked. */
  made: ReadonlyMap<string, ExistingProject>
}

export interface Linking {
  /** How many of the new projects are there; `null` while none is made. */
  making: { made: number; of: number } | null
  running: boolean
  failed: ReadonlyMap<string, LinkFailure>
  link: (links: readonly LinkToMake[]) => Promise<LinkingResult>
}

const NOTHING: ReadonlyMap<string, LinkFailure> = new Map()

const MADE_AT_ONCE = 3

/** Looked for by name first: one made by an earlier try whose answer was lost is taken, not made again. */
async function makeProjects(names: readonly string[], onMade: (made: number) => void): Promise<Map<string, ExistingProject>> {
  const made = new Map<string, ExistingProject>()
  if (names.length === 0) return made
  onMade(0)
  const there = new Map((await listProjects()).map((project) => [project.name, project]))
  const make = async (name: string): Promise<void> => {
    const project = there.get(name) ?? (await createProject(name).catch(() => null))
    if (project) made.set(name, { id: project.id, name })
    onMade(made.size)
  }
  await inTurns(names, make, MADE_AT_ONCE)
  return made
}

export function useLinking(serverId: string): Linking {
  const [running, setRunning] = useState(false)
  const [making, setMaking] = useState<Linking['making']>(null)
  const [failed, setFailed] = useState(NOTHING)

  const link = async (links: readonly LinkToMake[]): Promise<LinkingResult> => {
    setRunning(true)
    setFailed(NOTHING)
    const names = projectsToMake(links)
    const made = await makeProjects(names, (count) => setMaking({ made: count, of: names.length })).catch(() => new Map<string, ExistingProject>())
    setMaking(null)
    const wanted = new Map(links.map(({ folder, project }) => [folder, isExisting(project) ? project : made.get(project.name)]))
    const ready = [...wanted].flatMap(([folder, project]) => (project ? [{ folder, project }] : []))
    const answer = ready.length === 0 ? [] : await linkServerFolders(serverId, ready.map(({ folder, project }) => ({ projectId: project.id, folder }))).then(({ linked }) => linked, () => [])
    const done = new Set(answer.map(({ folder }) => folder))
    const linked = new Map(ready.filter(({ folder }) => done.has(folder)).map(({ folder, project }) => [folder, project]))
    const left = new Map([...wanted].flatMap(([folder, project]): [string, LinkFailure][] => (linked.has(folder) ? [] : [[folder, project ? 'link' : 'project']])))
    setFailed(left)
    setRunning(false)
    return { linked, failed: left, made }
  }
  return { running, making, failed, link }
}
