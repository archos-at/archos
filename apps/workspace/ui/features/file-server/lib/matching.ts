import type { FileServerView, FolderToLink, LikelyProject } from '@/lib/file-server/wire'

export interface ProjectChoice {
  id: string | null
  name: string
}
export type ExistingProject = ProjectChoice & { id: string }
export const isExisting = (choice: ProjectChoice): choice is ExistingProject => choice.id !== null

/** What the admin said about a folder; `null` leaves it out. A folder nobody touched follows the suggestion. */
export type Choices = ReadonlyMap<string, ProjectChoice | null>

export const MATCH_VIEWS = ['open', 'linked'] as const
export type MatchView = (typeof MATCH_VIEWS)[number]
export const isMatchView = (view: string): view is MatchView => MATCH_VIEWS.some((one) => one === view)

const WORTH_NAMING = 0.5

export function suggestedProject({ likely }: FolderToLink): ExistingProject | null {
  const [first, second] = [...likely].sort((a, b) => b.score - a.score)
  if (!first?.sure || first.score === second?.score) return null
  return { id: first.projectId, name: first.projectName }
}

/** A project worth a question, but not chosen unasked. */
export function possibleProject(folder: FolderToLink): ExistingProject | null {
  const [first] = [...folder.likely].sort((a, b) => b.score - a.score)
  return first && first.score >= WORTH_NAMING && !suggestedProject(folder) ? { id: first.projectId, name: first.projectName } : null
}

/** What speaks for the project a folder is given unasked. */
export const reasonFor = ({ likely }: FolderToLink, projectId: string | null): LikelyProject['because'] | null => likely.find((one) => one.projectId === projectId)?.because ?? null

export const onlySorts = ({ holds }: FolderToLink): boolean => holds !== null

export const isLinked = ({ linkedTo }: FolderToLink): boolean => linkedTo.length > 0

export function chosenProject(folder: FolderToLink, choices: Choices): ProjectChoice | null {
  if (isLinked(folder)) return null
  const said = choices.get(folder.folder)
  return said === undefined ? suggestedProject(folder) : said
}

const changedAt = ({ modified }: FolderToLink): number => (modified === null ? 0 : Date.parse(modified))

export interface OpenFolders {
  suggested: FolderToLink[]
  others: FolderToLink[]
  lately: FolderToLink[]
  /** Years, an archive: whoever wants one for a project searches for it. */
  sorting: FolderToLink[]
}

const RECENT_MS = 92 * 24 * 3_600_000
const NUMBERED = /\d{2}/
const NAMED = /^\p{L}/u

/** Where most folders carry a number, one without is no project: templates, bookkeeping. */
function shapeOfProjects(folders: readonly FolderToLink[]): RegExp {
  return folders.filter(({ name }) => NUMBERED.test(name)).length * 2 >= folders.length ? NUMBERED : NAMED
}

export function openFolders(folders: readonly FolderToLink[], now: number): OpenFolders {
  const shape = shapeOfProjects(folders.filter((folder) => !onlySorts(folder)))
  const looksLikeOne = ({ name }: FolderToLink): boolean => shape.test(name)
  const notLinked = folders.filter((folder) => !isLinked(folder))
  const open = notLinked.filter((folder) => !onlySorts(folder))
  const others = open
    .filter((folder) => !suggestedProject(folder))
    .sort((one, other) => Number(looksLikeOne(other)) - Number(looksLikeOne(one)) || changedAt(other) - changedAt(one))
  return {
    suggested: open.filter(suggestedProject),
    others,
    lately: others.filter((folder) => looksLikeOne(folder) && changedAt(folder) > now - RECENT_MS),
    sorting: notLinked.filter(onlySorts),
  }
}

export const latestOf = (folders: readonly FolderToLink[]): FolderToLink | undefined => folders.toSorted((one, other) => changedAt(other) - changedAt(one))[0]

export const projectFrom = ({ name }: FolderToLink): ProjectChoice => ({ id: null, name: name.trim() })

/** The links as they are now. A project is chosen unasked for one folder only: not when it has one already, nor when a second fits as well. */
export function withLinks(folders: readonly FolderToLink[], links: FileServerView['links'], supplied: ReadonlySet<string> = new Set(links.map(({ projectId }) => projectId))): FolderToLink[] {
  const claims = new Map<string, number[]>()
  for (const folder of folders) {
    const project = suggestedProject(folder)
    const score = folder.likely.find(({ projectId }) => projectId === project?.id)?.score
    if (project && score !== undefined) claims.set(project.id, [...(claims.get(project.id) ?? []), score])
  }
  const isBest = (projectId: string, score: number): boolean => {
    const [first, second] = (claims.get(projectId) ?? []).toSorted((one, other) => other - one)
    return score === first && second !== first
  }
  return folders.map((folder) => ({
    ...folder,
    likely: folder.likely.map((one) => ({ ...one, sure: one.sure && !supplied.has(one.projectId) && isBest(one.projectId, one.score) })),
    linkedTo: links.filter((link) => link.folder === folder.folder).map(({ projectId, projectName }) => ({ projectId, projectName })),
  }))
}

/** A shared folder that holds the projects is opened; one that is a project itself, or was linked as a whole, stands as it is. */
export const holdsProjects = (shared: FolderToLink): boolean => !isLinked(shared) && suggestedProject(shared) === null

export interface LinkToMake {
  folder: string
  project: ProjectChoice
}

export function linksToMake(folders: readonly FolderToLink[], choices: Choices): LinkToMake[] {
  const here = folders.flatMap((folder): LinkToMake[] => {
    const project = chosenProject(folder, choices)
    return project ? [{ folder: folder.folder, project }] : []
  })
  const listed = new Set(folders.map(({ folder }) => folder))
  const elsewhere = [...choices].flatMap(([folder, project]): LinkToMake[] => (project && !listed.has(folder) ? [{ folder, project }] : []))
  return [...here, ...elsewhere]
}

export const projectsToMake = (links: readonly LinkToMake[]): string[] => [...new Set(links.flatMap(({ project }) => (isExisting(project) ? [] : [project.name])))]

/** The folder without a project that is surely this one's: suggested for no other, and no second is as likely. */
export function suggestedFor(projectId: string, folders: readonly FolderToLink[]): FolderToLink | null {
  const scoreOf = ({ likely }: FolderToLink): number => likely.find((one) => one.projectId === projectId)?.score ?? 0
  const [first, second] = folders.filter((folder) => !isLinked(folder) && !onlySorts(folder) && suggestedProject(folder)?.id === projectId).sort((one, other) => scoreOf(other) - scoreOf(one))
  return first && (!second || scoreOf(first) > scoreOf(second)) ? first : null
}

export function likelyFor(projectId: string, folders: readonly FolderToLink[]): FolderToLink[] {
  const scoreOf = ({ likely }: FolderToLink): number => likely.find((one) => one.projectId === projectId)?.score ?? 0
  return folders
    .filter((folder) => scoreOf(folder) >= WORTH_NAMING && !folder.linkedTo.some((one) => one.projectId === projectId))
    .sort((a, b) => scoreOf(b) - scoreOf(a))
}
