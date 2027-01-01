'use client'

import { useState } from 'react'
import { linkServerFolders, unlinkServerFolder } from '@/adapters/api/file-server-client'
import { createProject, listProjects } from '@/adapters/api/projects-client'
import { deleteEmptyProject } from '@/adapters/api/project-lifecycle-client'
import type { FolderLink, LinkedAtOnce } from '@/lib/file-server/folder-links'
import { inTurns } from './use-folders-to-link'
import type { Answer, AskingWholeFolder } from './use-whole-folder'
import { isExisting, projectsToMake, type ExistingProject, type LinkToMake } from '../lib/matching'

export type LinkFailure = 'project' | 'link'

export interface LinkingResult {
  linked: ReadonlyMap<string, ExistingProject>
  failed: ReadonlyMap<string, LinkFailure>
  /** The projects that were made, also for folders that could then not be linked. */
  made: ReadonlyMap<string, ExistingProject>
  created: readonly ExistingProject[]
  left: ReadonlyMap<string, Exclude<Answer, 'open'>>
}

export interface Undone {
  stillLinked: ReadonlySet<string>
  deleted: number
  kept: number
}

export interface Linking {
  /** How many of the new projects are there; `null` while none is made. */
  making: { made: number; of: number } | null
  running: boolean
  failed: ReadonlyMap<string, LinkFailure>
  link: (links: readonly LinkToMake[]) => Promise<LinkingResult>
  undo: (what: { links: readonly FolderLink[]; created: readonly ExistingProject[] }) => Promise<Undone>
}

const NOTHING: ReadonlyMap<string, LinkFailure> = new Map()

const MADE_AT_ONCE = 3

/** Looked for by name first: one made by an earlier try whose answer was lost is taken, not made again. */
async function makeProjects(names: readonly string[], onMade: (made: number) => void): Promise<{ made: Map<string, ExistingProject>; created: ExistingProject[] }> {
  const made = new Map<string, ExistingProject>()
  const created: ExistingProject[] = []
  if (names.length === 0) return { made, created }
  onMade(0)
  const there = new Map((await listProjects()).map((project) => [project.name, project]))
  const make = async (name: string): Promise<void> => {
    const known = there.get(name)
    const project = known ?? (await createProject(name).catch(() => null))
    if (project) made.set(name, { id: project.id, name })
    if (project && !known) created.push({ id: project.id, name })
    onMade(made.size)
  }
  await inTurns(names, make, MADE_AT_ONCE)
  return { made, created }
}

export function useLinking(serverId: string, askWhole: AskingWholeFolder['ask']): Linking {
  const [running, setRunning] = useState(false)
  const [making, setMaking] = useState<Linking['making']>(null)
  const [failed, setFailed] = useState(NOTHING)

  const placeAll = async (ready: readonly { folder: string; project: ExistingProject }[], created: readonly ExistingProject[]): Promise<{ done: ReadonlySet<string>; left: LinkingResult['left'] }> => {
    const send = (links: readonly FolderLink[]): Promise<LinkedAtOnce> => (links.length === 0 ? Promise.resolve({ linked: [], failed: [] }) : linkServerFolders(serverId, links).catch(() => ({ linked: [], failed: [] })))
    const { linked, failed } = await send(ready.map(({ folder, project }) => ({ projectId: project.id, folder })))
    const done = new Set(linked.map(({ folder }) => folder))
    const left = new Map<string, Exclude<Answer, 'open'>>()
    for (const { folder, held } of failed) {
      const project = held && ready.find((one) => one.folder === folder)?.project
      if (!project) continue
      const answer = await askWhole({ folder, held, project: { ...project, isNew: created.some(({ id }) => id === project.id) } })
      if (answer !== 'open') left.set(folder, answer)
      else for (const one of (await send([{ projectId: project.id, folder, confirmed: true }])).linked) done.add(one.folder)
    }
    return { done, left }
  }

  const link = async (links: readonly LinkToMake[]): Promise<LinkingResult> => {
    setRunning(true)
    setFailed(NOTHING)
    const names = projectsToMake(links)
    const { made, created } = await makeProjects(names, (count) => setMaking({ made: count, of: names.length })).catch(() => ({ made: new Map<string, ExistingProject>(), created: [] }))
    setMaking(null)
    const wanted = new Map(links.map(({ folder, project }) => [folder, isExisting(project) ? project : made.get(project.name)]))
    const ready = [...wanted].flatMap(([folder, project]) => (project ? [{ folder, project }] : []))
    const { done, left } = await placeAll(ready, created)
    const unwanted = created.filter(({ id }) => ready.some(({ folder, project }) => project.id === id && left.has(folder)) && !ready.some(({ folder, project }) => project.id === id && !left.has(folder)))
    await inTurns(unwanted, ({ id, name }) => deleteEmptyProject(id, name).then(() => made.delete(name), () => undefined), MADE_AT_ONCE)
    const linked = new Map(ready.filter(({ folder }) => done.has(folder)).map(({ folder, project }) => [folder, project]))
    const missed = new Map([...wanted].flatMap(([folder, project]): [string, LinkFailure][] => (linked.has(folder) || left.has(folder) ? [] : [[folder, project ? 'link' : 'project']])))
    setFailed(missed)
    setRunning(false)
    return { linked, failed: missed, made, created: created.filter((one) => !unwanted.includes(one)), left }
  }
  const undo: Linking['undo'] = async ({ links, created }) => {
    setRunning(true)
    const unlinked = await inTurns(links, ({ projectId, folder }) => unlinkServerFolder(projectId, { serverId, folder }).then(() => null, () => ({ projectId, folder })))
    const left = unlinked.filter((link) => link !== null)
    const free = created.filter(({ id }) => !left.some(({ projectId }) => projectId === id))
    const gone = await inTurns(free, ({ id, name }) => deleteEmptyProject(id, name).then(() => true, () => false), MADE_AT_ONCE)
    setRunning(false)
    const deleted = gone.filter(Boolean).length
    return { stillLinked: new Set(left.map(({ folder }) => folder)), deleted, kept: free.length - deleted }
  }
  return { running, making, failed, link, undo }
}
