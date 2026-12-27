import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import type { BcfExtensions, BcfTopic } from '@/lib/bcf/model'
import { writeBcf } from '@/lib/bcf/write'
import { PRODUCT_NAME } from '@/lib/brand'
import { fileSlug } from '@/lib/text/latinize'
import type { MinutesContent, MinutesItem } from './wire'

const NAMESPACE = 'c1f4a7e2-3b58-4d6c-9e0a-5f2b8d1c7a46'

const TOPIC_TYPE: Record<MinutesItem['kind'], string> = {
  correction: 'Correction',
  question: 'Question',
  note: 'Note',
  suggestion: 'Suggestion',
}

const TOPIC_STATUS: Record<MinutesItem['status'], string> = {
  open: 'Open',
  not_decided: 'Open',
  closed: 'Closed',
  dismissed: 'Closed',
}

const DECISION_WORDS: Record<MinutesItem['decision'], string | null> = {
  recorded: null,
  closed: 'Closed in the meeting, no change.',
  discussed: 'Discussed, still open.',
  raised: 'Raised in the meeting.',
  not_discussed: 'Not discussed.',
  none: null,
}

function topicOf(minutes: MinutesContent, item: MinutesItem, author: string): BcfTopic {
  const asOf = new Date(minutes.asOf)
  const decision = item.decisionText ?? DECISION_WORDS[item.decision]
  return {
    guid: uuidv5(`${minutes.documentId}:${item.annotationId}`, NAMESPACE),
    title: `${item.number} · ${item.title}`,
    description: decision,
    topicType: TOPIC_TYPE[item.kind],
    topicStatus: TOPIC_STATUS[item.status],
    priority: null,
    labels: [TOPIC_TYPE[item.kind]],
    assignedTo: item.actionBy,
    dueDate: item.dueOn,
    stage: null,
    serverAssignedId: null,
    creationDate: asOf,
    creationAuthor: author,
    modifiedDate: null,
    modifiedAuthor: null,
    files: [{ ifcProject: null, filename: minutes.sheet, date: asOf }],
    relatedTopics: [],
    comments:
      decision && minutes.meeting
        ? [
            {
              guid: uuidv5(`${minutes.documentId}:${item.annotationId}:${minutes.asOf}`, NAMESPACE),
              date: asOf,
              author,
              text: `Meeting ${minutes.meeting.day}: ${decision}`,
              modifiedDate: null,
              modifiedAuthor: null,
              viewpointGuid: null,
            },
          ]
        : [],
    viewpoints: [],
  }
}

const NO_EXTENSIONS: BcfExtensions = { topicTypes: [], topicStatuses: [], priorities: [], topicLabels: [], stages: [], users: [] }

export function minutesBcf(minutes: MinutesContent, author: string): { filename: string; bytes: Uint8Array; topics: number } {
  const signed = author.trim() || minutes.office?.trim() || PRODUCT_NAME
  const topics = minutes.items.map((item) => topicOf(minutes, item, signed))
  const stem = fileSlug(minutes.sheet, { lowercase: false }) || 'sheet'
  return {
    filename: `minutes-${stem}-${minutes.day}.bcfzip`,
    bytes: writeBcf({ projectName: null, topics, extensions: NO_EXTENSIONS }, '2.1'),
    topics: topics.length,
  }
}
