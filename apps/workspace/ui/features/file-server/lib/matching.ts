import type { FileServerView, FolderToLink } from '@/lib/file-server/wire'

export interface ProjectChoice {
  id: string
  name: string
}

/** What the admin said about a folder; `null` leaves it out. A folder nobody touched follows the suggestion. */
export type Choices = ReadonlyMap<string, ProjectChoice | null>

export const MATCH_VIEWS = ['open', 'unmatched', 'linked'] as const
export type MatchView = (typeof MATCH_VIEWS)[number]
export const isMatchView = (view: string): view is MatchView => MATCH_VIEWS.some((one) => one === view)

const SURE = 0.5

export function suggestedProject({ likely }: FolderToLink): ProjectChoice | null {
  const [first, second] = [...likely].sort((a, b) => b.score - a.score)
  if (!first || first.score < SURE || first.score === second?.score) return null
  return { id: first.projectId, name: first.projectName }
}

export const isLinked = ({ linkedTo }: FolderToLink): boolean => linkedTo.length > 0

export function chosenProject(folder: FolderToLink, choices: Choices): ProjectChoice | null {
  if (isLinked(folder)) return null
  const said = choices.get(folder.folder)
  return said === undefined ? suggestedProject(folder) : said
}

/** A folder stays where it is while a project is picked for it: only the suggestion and the link decide. */
export const isOpenIn = (folder: FolderToLink, view: Exclude<MatchView, 'linked'>): boolean =>
  !isLinked(folder) && (view === 'open' || suggestedProject(folder) === null)

export const withLinks = (folders: readonly FolderToLink[], links: FileServerView['links']): FolderToLink[] =>
  folders.map((folder) => ({
    ...folder,
    linkedTo: links.filter((link) => link.folder === folder.folder).map(({ projectId, projectName }) => ({ projectId, projectName })),
  }))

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

export function likelyFor(projectId: string, folders: readonly FolderToLink[]): FolderToLink[] {
  const scoreOf = ({ likely }: FolderToLink): number => likely.find((one) => one.projectId === projectId)?.score ?? 0
  return folders
    .filter((folder) => scoreOf(folder) >= SURE && !folder.linkedTo.some((one) => one.projectId === projectId))
    .sort((a, b) => scoreOf(b) - scoreOf(a))
}
