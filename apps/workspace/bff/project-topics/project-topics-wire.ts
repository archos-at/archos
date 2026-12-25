import { z } from 'zod'
import type { PartyLabelView } from '@/lib/project-parties/project-parties-wire'
import {
  AGREEMENT_QUOTE_MAX,
  AGREEMENT_REASON_MAX,
  TOPIC_DEFINITION_MAX,
  TOPIC_NAME_MAX,
  TOPIC_SPLIT_LINKS_MAX,
  TOPIC_TAG_MAX,
  TOPIC_TAGS_MAX,
} from './topic-vocabulary'

const name = z.string().trim().min(1).max(TOPIC_NAME_MAX).describe('Something the parties can agree on, e.g. a beam’s load assumption.')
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
  .describe('Drawing numbers or building parts the topic concerns.')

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

export const topicAgreementCreateSchema = z
  .object({
    entryId: z.uuid().describe('The mail the agreed state is quoted from, one under the topic: from mail-topic-get `view: topic`.'),
    quote: z
      .string()
      .trim()
      .min(1)
      .max(AGREEMENT_QUOTE_MAX)
      .describe('The passage of the mail’s own text, word for word, that states what was agreed.'),
    confirm: z.boolean().default(false).describe('Confirm it at once; otherwise it waits for a project member to confirm it.'),
  })
  .strict()
export type TopicAgreementCreateBody = z.infer<typeof topicAgreementCreateSchema>
export type TopicAgreementCreateInput = z.input<typeof topicAgreementCreateSchema>

export const topicAgreementRevokeSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(AGREEMENT_REASON_MAX)
      .nullable()
      .optional()
      .transform((value) => (value ? value : null))
      .describe('Why the agreed state no longer holds; empty or null for none.'),
  })
  .strict()
export type TopicAgreementRevokeBody = z.infer<typeof topicAgreementRevokeSchema>
export type TopicAgreementRevokeInput = z.input<typeof topicAgreementRevokeSchema>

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
  agreements: TopicAgreementsView
}

export type AgreementMailView =
  | (Pick<TopicMailView, 'entryId' | 'threadId' | 'documentId' | 'threadName' | 'heading' | 'sender' | 'party' | 'sentAt'> & { removed: false })
  | { removed: true; heading: string; sender: string | null; sentAt: string }

export interface AgreementPersonView {
  userId: string
  name: string | null
  at: string
}

export interface TopicAgreementView {
  id: string
  quote: string
  status: 'proposed' | 'agreed' | 'revoked'
  superseded: boolean
  mail: AgreementMailView
  marked: AgreementPersonView
  confirmed: AgreementPersonView | null
  revoked: (AgreementPersonView & { reason: string | null }) | null
}

export interface TopicAgreementsView {
  /** The agreed state: the confirmed, unrevoked agreement quoting the latest mail. */
  current: TopicAgreementView | null
  all: TopicAgreementView[]
  canRevokeAgreed: boolean
}

export interface TopicMailTextView {
  entryId: string
  heading: string
  sentAt: string
  text: string
}
