import 'server-only'
import { BadRequestError, ConflictError, ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { listProjects } from '@/lib/projects/service'
import { countFoldersAcross, countParts, listDecisionFolders, moveFolder } from './repository'
import { actorOf, deskOf, knownSpelling } from './service'
import { DECISION_REFUSAL } from './vocabulary'
import type { DecisionFolders, RenameDecisionFolderRequest } from './wire'

export async function readDecisionFolders(session: AuthorizedSession, projectId: string): Promise<DecisionFolders> {
  const { scope, reader } = await deskOf(session, projectId, 'read')
  const others = listProjects(session).then((projects) => projects.map((project) => project.id).filter((id) => id !== projectId))
  const [folders, parts, elsewhere] = await Promise.all([
    listDecisionFolders(scope, reader),
    countParts(scope, reader),
    others.then((ids) => countFoldersAcross(session.organizationId, ids)),
  ])
  return { folders, parts, officeFolders: elsewhere.filter(({ name }) => knownSpelling(name, folders) === undefined) }
}

/** One step for the whole project, so its lead does it: everybody finds their decisions under the new name. */
export async function renameDecisionFolder(session: AuthorizedSession, projectId: string, { from, to, join }: RenameDecisionFolderRequest): Promise<{ moved: number }> {
  const { scope, reader } = await deskOf(session, projectId, 'write')
  if (!reader.leads) throw new ForbiddenError('A project lead renames a folder for the whole project.', { reason: DECISION_REFUSAL.leadRenames })
  const others = (await listDecisionFolders(scope, reader)).filter((folder) => folder.name !== from)
  const taken = to === null ? undefined : knownSpelling(to, others)
  if (taken !== undefined && !join) {
    throw new ConflictError(`There is already a folder “${taken}”. Send \`join: true\` to put these decisions into it.`, { reason: DECISION_REFUSAL.folderExists, name: taken })
  }
  if (taken !== undefined) requirePersonDecision('Putting two folders of decisions together')
  if (to === from) throw new BadRequestError('The folder already has that name.')
  return { moved: await moveFolder(scope, reader, actorOf(session), from, taken ?? to) }
}
