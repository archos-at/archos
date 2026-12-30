import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { resolveShelfFolderPath } from '@/lib/documents/folder-path'
import { projectShelf } from '@/lib/documents/shelf'
import type { OtherProject } from './belongs-elsewhere-types'
import { leadingNumbers, otherProjectNamed } from './leading-number'
import { listOpenProjectNames } from './repository'
import { projectsHolding } from './service'

interface Arrived {
  projectId: string
  folderId: string | null
  name: string
  /** Where the file lay in the folder that was uploaded, its own name included. */
  originPath: string | null
}

const stepsOf = (path: string): string[] => path.split(/[\\/]/).filter(Boolean)

/** The project a file seems to be meant for instead, told by the project number its path begins with. Only one this person may file in; a project they do not see is as if there were none. */
export async function mayBelongTo(session: AuthorizedSession, { projectId, folderId, name, originPath }: Arrived): Promise<OtherProject | null> {
  const steps = [...stepsOf(originPath ?? '').slice(0, -1), name]
  if (leadingNumbers(steps).length === 0) return null
  const projects = await listOpenProjectNames(session.organizationId)
  const current = projects.find(({ id }) => id === projectId)
  const other = current && otherProjectNamed(steps, current, projects)
  if (!other) return null
  const folder = folderId ? await resolveShelfFolderPath(projectShelf(projectId), folderId, session.organizationId) : null
  if (folder && otherProjectNamed(stepsOf(folder), current, projects)?.id === other.id) return null
  const [open] = await projectsHolding(session, projects.filter(({ id }) => id === other.id), ['project:documents:write'])
  return open ? { projectId: open.id, projectName: open.name } : null
}
