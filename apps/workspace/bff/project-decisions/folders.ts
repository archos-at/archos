import 'server-only'
import { BadRequestError, ConflictError, ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { listProjects } from '@/lib/projects/service'
import { countFoldersAcross, countParts, FolderTakenError, listDecisionFolders, moveFolder } from './repository'
import { actorOf, deskOf } from './service'
import { DECISION_REFUSAL } from './vocabulary'
import { mixesFolders, type DecisionFolders, type RenameDecisionFolderRequest } from './wire'

export async function readDecisionFolders(session: AuthorizedSession, projectId: string): Promise<DecisionFolders> {
  const { scope, reader } = await deskOf(session, projectId, 'read')
  const others = listProjects(session).then((projects) => projects.map((project) => project.id).filter((id) => id !== projectId))
  const [folders, parts, elsewhere] = await Promise.all([
    listDecisionFolders(scope, reader),
    countParts(scope, reader),
    others.then((ids) => countFoldersAcross(session.organizationId, ids)),
  ])
  const own = new Set(folders.map(({ name }) => name.toLowerCase()))
  return { folders, parts, officeFolders: elsewhere.filter(({ name }) => !own.has(name.toLowerCase())) }
}

/** One step for the whole project, so its lead does it: everybody finds their decisions under the new name. */
export async function renameDecisionFolder(session: AuthorizedSession, projectId: string, move: RenameDecisionFolderRequest): Promise<{ moved: number }> {
  const { scope, reader } = await deskOf(session, projectId, 'write')
  if (!reader.leads) throw new ForbiddenError('A project lead renames a folder for the whole project.', { reason: DECISION_REFUSAL.leadRenames })
  if (move.to === move.from) throw new BadRequestError('The folder already has that name.')
  if (mixesFolders(move)) requirePersonDecision('Putting decisions together that lay in different folders')
  const moved = await moveFolder(scope, reader, actorOf(session), move).catch((error: unknown) => {
    if (!(error instanceof FolderTakenError)) throw error
    throw new ConflictError(`There is already a folder “${error.folder}”. Send \`join: true\` to put these decisions into it.`, { reason: DECISION_REFUSAL.folderExists, name: error.folder })
  })
  return { moved }
}
