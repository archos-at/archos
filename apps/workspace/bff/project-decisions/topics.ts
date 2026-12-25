import 'server-only'
import { BadRequestError, ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { distinctTopicNames, resolveTopic } from '@/lib/memory-topics/topic'
import { listProjects } from '@/lib/projects/service'
import { countParts, countTopics, countTopicsAcross, listDecisionTopics, moveTopic } from './repository'
import { actorOf, deskOf } from './service'
import { DECISION_REFUSAL } from './vocabulary'
import type { DecisionTopics, RenameDecisionTopicRequest } from './wire'

const folded = (name: string): string => name.toLocaleLowerCase('de')

export async function readDecisionTopics(session: AuthorizedSession, projectId: string): Promise<DecisionTopics> {
  const { scope, reader } = await deskOf(session, projectId, 'read')
  const others = listProjects(session).then((projects) => projects.map((project) => project.id).filter((id) => id !== projectId))
  const [topics, parts, elsewhere] = await Promise.all([
    countTopics(scope, reader),
    countParts(scope, reader),
    others.then((ids) => countTopicsAcross(session.organizationId, ids)),
  ])
  const here = new Set(topics.map((topic) => folded(topic.name)))
  return { topics, parts, officeTopics: elsewhere.filter((topic) => !here.has(folded(topic.name))) }
}

/** One step for the whole project, so its lead does it: everybody finds their decisions under the new name. */
export async function renameDecisionTopic(session: AuthorizedSession, projectId: string, { from, to }: RenameDecisionTopicRequest): Promise<{ moved: number }> {
  const { scope, reader } = await deskOf(session, projectId, 'write')
  if (!reader.leads) throw new ForbiddenError('A project lead renames a topic for the whole project.', { reason: DECISION_REFUSAL.leadRenames })
  const others = distinctTopicNames((await listDecisionTopics(scope, reader)).map((topic) => ({ topic }))).filter((name) => name !== from)
  const name = resolveTopic(to, others)
  if (name === from) throw new BadRequestError('The topic already has that name.')
  return { moved: await moveTopic(scope, reader, actorOf(session), from, name) }
}
