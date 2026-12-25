import type { BcfComment, BcfTopic, BcfTopicRead, BcfViewpoint, BcfViewpointRead } from '@/lib/bcf/model'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { DocumentAnnotationReplyRow } from '@/lib/db/schema/document-annotations'
import type { DirectoryPerson } from '@/lib/sharing/directory'
import { isAgentKind } from '@/lib/agent-kind'
import { PRODUCT_NAME } from '@/lib/brand'
import { statusOf, TOPIC_STATUS_OF, TOPIC_TYPE_OF, titleOf, topicKey } from './bcf-map'
import type { AnnotationRecord } from './repository'
import type { AnnotationStatus } from './types'

type People = ReadonlyMap<string, DirectoryPerson>

export const personOf = (people: People, userId: string | null): string | null => {
  if (!userId) return null
  const person = people.get(userId)
  return person?.email ?? person?.name ?? null
}

/** BCF requires an author on every topic and comment; one the directory no longer names (a guest, a colleague who left) is written as unknown. */
export const UNKNOWN_AUTHOR = 'unknown'

const authorOf = (people: People, authorKind: string, userId: string | null): string =>
  isAgentKind(authorKind) ? PRODUCT_NAME : (personOf(people, userId) ?? UNKNOWN_AUTHOR)

export const commentOf = (reply: DocumentAnnotationReplyRow, people: People): BcfComment => ({
  guid: reply.sourceCommentGuid ?? reply.id,
  date: reply.sourceDate ?? reply.createdAt,
  author: reply.importedBy && reply.sourceAuthor ? reply.sourceAuthor : authorOf(people, reply.authorKind, reply.createdBy),
  text: reply.body,
  modifiedDate: reply.editedAt,
  modifiedAuthor: reply.editedAt ? authorOf(people, reply.authorKind, reply.createdBy) : null,
  viewpointGuid: null,
})

export function topicOf(mark: AnnotationRecord, viewpoints: BcfViewpoint[], people: People, file: BcfTopic['files'][number]): BcfTopic {
  const status = mark.status === 'proposed' ? 'open' : mark.status
  return {
    guid: mark.sourceTopicGuid ?? mark.id,
    title: titleOf(mark),
    description: mark.body,
    topicType: TOPIC_TYPE_OF[mark.kind],
    topicStatus: TOPIC_STATUS_OF[status],
    priority: null,
    labels: [],
    assignedTo: personOf(people, mark.assigneeUserId),
    dueDate: mark.dueOn ? `${mark.dueOn}T00:00:00Z` : null,
    stage: null,
    serverAssignedId: String(mark.number),
    creationDate: mark.sourceDate ?? mark.createdAt,
    creationAuthor: mark.sourceAuthor ?? authorOf(people, mark.authorKind, mark.createdBy),
    modifiedDate: mark.updatedAt,
    modifiedAuthor: null,
    files: [file],
    relatedTopics: [],
    comments: mark.replies.map((reply) => commentOf(reply, people)),
    viewpoints,
  }
}

export interface TopicNews {
  comments: BcfComment[]
  viewpoints: BcfViewpointRead[]
  status: { to: Exclude<AnnotationStatus, 'proposed'> } | { kept: string } | null
}

/** A file never reopens a mark: the other tool most likely never saw it closed; whoever wants it open reopens it here. */
export function newsOf(
  topic: Pick<BcfTopicRead, 'comments' | 'viewpoints' | 'topicStatus' | 'modifiedDate'>,
  mark: Pick<AnnotationRecord, 'status' | 'updatedAt'> & { replies: readonly Pick<AnnotationRecord['replies'][number], 'id' | 'sourceCommentGuid'>[] },
  viewpoints: readonly Pick<AnnotationViewpointRow, 'id' | 'sourceGuid'>[]
): TopicNews {
  const known = new Set(mark.replies.flatMap((reply) => [reply.id, reply.sourceCommentGuid ?? []].flat()))
  const seen = new Set(viewpoints.flatMap((view) => [view.id, view.sourceGuid ?? []].flat()))
  const wanted = statusOf(topic.topicStatus).value
  let status: TopicNews['status'] = null
  if (topic.topicStatus && mark.status !== 'proposed' && wanted !== mark.status) {
    const changedThere = latestOf(topic.modifiedDate, latestCommentDate(topic.comments))
    const later = changedThere !== null && changedThere.getTime() > mark.updatedAt.getTime()
    status = later && wanted !== 'open' ? { to: wanted } : { kept: topic.topicStatus }
  }
  return {
    comments: topic.comments.filter((comment) => !known.has(topicKey(comment.guid))),
    viewpoints: topic.viewpoints.filter((viewpoint) => !seen.has(topicKey(viewpoint.guid))),
    status,
  }
}

function latestCommentDate(comments: readonly BcfComment[]): Date | null {
  const times = comments.map((comment) => (comment.modifiedDate ?? comment.date)?.getTime() ?? 0)
  const latest = Math.max(0, ...times)
  return latest > 0 ? new Date(latest) : null
}

function latestOf(...dates: (Date | null)[]): Date | null {
  const times = dates.flatMap((date) => (date ? [date.getTime()] : []))
  return times.length > 0 ? new Date(Math.max(...times)) : null
}
