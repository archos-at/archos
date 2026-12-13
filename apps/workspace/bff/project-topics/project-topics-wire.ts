import { z } from 'zod'
import type { PartyLabelView } from '@/lib/project-parties/project-parties-wire'
import { TOPIC_DEFINITION_MAX, TOPIC_NAME_MAX, TOPIC_SPLIT_LINKS_MAX, TOPIC_TAG_MAX, TOPIC_TAGS_MAX } from './topic-vocabulary'

const name = z.string().trim().min(1).max(TOPIC_NAME_MAX).describe('Something the parties can agree on, e.g. „Träger DG – Lastannahme“.')
const definition = z
  .string()
  .trim()
  .max(TOPIC_DEFINITION_MAX)
  .nullable()
  .transform((value) => (value ? value : null))
  .describe('One sentence saying what belongs to the topic; empty or null for none.')
const tags = z
  .array(z.string().trim().min(1).max(TOPIC_TAG_MAX))
  .max(TOPIC_TAGS_MAX)
  .describe('Plan numbers or building parts, e.g. „A-201“, „Dachgeschoss“.')

export const projectTopicCreateSchema = z
  .object({ name, definition: definition.optional(), tags: tags.default([]) })
  .strict()
export type ProjectTopicCreateBody = z.infer<typeof projectTopicCreateSchema>
export type ProjectTopicCreateInput = z.input<typeof projectTopicCreateSchema>

export const projectTopicUpdateSchema = z
  .object({ name: name.optional(), definition: definition.optional(), tags: tags.optional() })
  .strict()
  .refine((body) => body.name !== undefined || body.definition !== undefined || body.tags !== undefined, { message: 'Name, definition or tags' })
export type ProjectTopicUpdateBody = z.infer<typeof projectTopicUpdateSchema>
export type ProjectTopicUpdateInput = z.input<typeof projectTopicUpdateSchema>

export const projectTopicMergeSchema = z
  .object({ into: z.uuid().describe('The topic that keeps its name and takes every mail of this one.') })
  .strict()
export type ProjectTopicMergeBody = z.infer<typeof projectTopicMergeSchema>

export const projectTopicSplitSchema = z
  .object({
    name,
    definition: definition.optional(),
    tags: tags.default([]),
    threadIds: z.array(z.uuid()).max(TOPIC_SPLIT_LINKS_MAX).default([]).describe('Mail threads of this topic that move to the new one.'),
    entryIds: z.array(z.uuid()).max(TOPIC_SPLIT_LINKS_MAX).default([]).describe('Single mails of this topic that move to the new one.'),
  })
  .strict()
  .refine((body) => body.threadIds.length + body.entryIds.length > 0, { message: 'At least one mail thread or mail moves' })
export type ProjectTopicSplitBody = z.infer<typeof projectTopicSplitSchema>
export type ProjectTopicSplitInput = z.input<typeof projectTopicSplitSchema>

export interface TopicLabelView {
  id: string
  name: string
}

export interface ProjectTopicView extends TopicLabelView {
  definition: string | null
  tags: string[]
}

export interface ProjectTopicsView {
  topics: ProjectTopicView[]
  canEdit: boolean
}

/** One mail of a topic: through its whole thread („thread“) or by itself („mail“). */
export interface TopicMailView {
  entryId: string
  threadId: string
  documentId: string
  threadName: string
  heading: string
  sender: string | null
  party: PartyLabelView | null
  sentAt: string
  via: 'thread' | 'mail'
}

export interface ProjectTopicPageView {
  topic: ProjectTopicView
  mails: TopicMailView[]
  /** More mails than the page holds; the newest are shown. */
  truncated: boolean
  canEdit: boolean
}
