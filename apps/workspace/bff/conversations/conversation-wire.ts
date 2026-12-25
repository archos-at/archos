import { z } from 'zod'
import { CARD_DECISIONS } from '@/features/cards/card-decision'
import { CONVERSATION_ENGAGEMENTS } from '@/lib/db/schema/conversations'
import { MAX_MENTIONS_PER_MESSAGE, MAX_MESSAGES_PER_REQUEST } from '@/lib/limits/catalog'

export const NOTICE_MESSAGE_TYPES = ['status', 'error'] as const

export const deleteConversationQuerySchema = z.object({
  onlyIfEmpty: z
    .enum(['true'])
    .optional()
    .describe('Erase the chat only while it holds no message; otherwise the answer is a conflict and the chat stays.'),
})

export const createConversationSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().nullable().optional(),
  projectId: z.guid().nullable().optional(),
  subjectResourceType: z.literal('document').nullable().optional(),
  subjectResourceId: z.string().min(1).max(128).nullable().optional(),
  temporary: z
    .boolean()
    .optional()
    .describe('True starts a temporary conversation: nothing from it is kept in project, organization or personal memory.'),
  personal: z
    .boolean()
    .optional()
    .describe('True starts the chat on the person\'s personal side, which lists only chats started there. Ignored with a `projectId`.'),
})

export const CONVERSATION_PAGE_MAX = 200

export const listConversationsQuerySchema = z.object({
  projectId: z.guid().optional().describe('This project’s chats and the projectless ones.'),
  place: z
    .enum(['personal', 'project'])
    .optional()
    .describe('`personal`: the chats started on the personal side; `project`: `projectId`’s only.'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(CONVERSATION_PAGE_MAX)
    .default(50)
    .describe(`Page size (default 50, most ${CONVERSATION_PAGE_MAX}).`),
  cursor: z.string().min(1).max(128).optional().describe('The previous `nextCursor`.'),
}).refine((query) => query.place !== 'project' || query.projectId !== undefined, {
  message: '`place=project` needs a `projectId`.',
  path: ['place'],
})

export const deleteOwnConversationsQuerySchema = z
  .object({
    place: z
      .enum(['personal', 'project'])
      .describe('`personal`: the caller\'s own chats started on the personal side; `project`: the caller\'s own chats in `projectId`.'),
    projectId: z.guid().optional().describe('The project whose chats `place=project` deletes.'),
  })
  .refine((query) => (query.place === 'project') === (query.projectId !== undefined), {
    message: '`place=project` needs a `projectId`, and `place=personal` takes none.',
    path: ['projectId'],
  })

export const MESSAGE_INCLUDES = ['citations', 'steps', 'metadata'] as const
export type MessageInclude = (typeof MESSAGE_INCLUDES)[number]

export const MESSAGE_PAGE_MAX = 200

export const listMessagesQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MESSAGE_PAGE_MAX)
    .default(50)
    .describe(`Page size (default 50, most ${MESSAGE_PAGE_MAX}).`),
  cursor: z
    .string()
    .guid()
    .optional()
    .describe('The previous `nextCursor`: earlier messages.'),
  include: z
    .string()
    .max(64)
    .refine((value) => value.split(',').every((part) => (MESSAGE_INCLUDES as readonly string[]).includes(part.trim())), {
      message: `include is a comma-separated list of ${MESSAGE_INCLUDES.join(', ')}`,
    })
    .optional()
    .describe(
      'Comma-separated extras, none by default: `citations` (sources with snippets), `steps` (thinking steps), `metadata` (cards, provenance, the rest).',
    ),
})

export const listAnswerTrailsQuerySchema = z.object({
  limit: listMessagesQuerySchema.shape.limit,
  cursor: z.string().guid().optional().describe('The previous `nextCursor`: earlier answers.'),
})

export const updateConversationSchema = z
  .object({
    title: z.string().min(1).optional(),
    engagement: z.enum(CONVERSATION_ENGAGEMENTS).optional(),
    temporary: z
      .boolean()
      .optional()
      .describe(
        'True makes the conversation temporary: from now on nothing from it is kept in project, organization or personal memory. ' +
          'False keeps memory again from the next turn; nothing from the turns before is kept.',
      ),
  })
  .refine((body) => body.title !== undefined || body.engagement !== undefined || body.temporary !== undefined, {
    message: 'Provide title, engagement or temporary',
  })

export const generateTitleSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .max(20),
  locale: z.string().optional(),
})

export const markReadSchema = z.object({
  lastReadMessageId: z.string().min(1).max(128).nullable().optional(),
})

const mentionSchema = z.object({
  targetId: z.string().min(1).max(128),
})

const createMessageSchema = z.object({
  id: z.string().min(1).max(128),
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: z.string(),
  messageType: z.string().min(1).max(64).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.string().optional(),
  sentAt: z.string().optional().describe('The sender’s own clock while sending; `createdAt` is read against it.'),
  mentions: z.array(mentionSchema).max(MAX_MENTIONS_PER_MESSAGE).optional(),
  mentionNote: z.string().max(500).nullable().optional(),
})

export const createMessagesSchema = z.union([
  createMessageSchema,
  z.array(createMessageSchema).min(1).max(MAX_MESSAGES_PER_REQUEST),
])

const MAX_CARD_INTERACTIONS = 64

export const updateMessageSchema = z
  .object({
    cardInteractions: z
      .record(
        z.string().min(1).max(64),
        z.object({
          decision: z.enum(CARD_DECISIONS),
          decidedAt: z.string().datetime(),
        })
      )
      .refine((map) => Object.keys(map).length <= MAX_CARD_INTERACTIONS, {
        message: `At most ${MAX_CARD_INTERACTIONS} card interactions per message`,
      })
      .optional(),
    provenance: z.unknown().optional(),
    promptState: z.unknown().optional(),
    stages: z.unknown().optional(),
  })
  .refine(
    (body) =>
      body.cardInteractions !== undefined ||
      body.provenance !== undefined ||
      body.promptState !== undefined ||
      body.stages !== undefined,
    { message: 'Provide cardInteractions, provenance, promptState or stages' }
  )

const MAX_SHOWN_CHARS = 200_000

export const cutStoppedAnswerSchema = z.object({
  turnId: z.guid(),
  shown: z.string().max(MAX_SHOWN_CHARS),
})

export const fileDraftBodySchema = z
  .object({
    path: z
      .string()
      .min(1)
      .max(500)
      .describe('The draft’s path as its card names it (`/drafts/<name>.<ext>`): Markdown, .docx, .xlsx, .pptx, .pdf, .svg or .png.'),
    title: z.string().max(500).optional().describe('The document’s title; omitted, taken from the draft.'),
    force: z
      .boolean()
      .optional()
      .default(false)
      .describe('File it beside a document of the same name, once the person confirmed.'),
    folderId: z
      .guid()
      .nullable()
      .optional()
      .describe('The folder to file into, from folder-list; null files at the project root; omit for the default folder.'),
    folder: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .optional()
      .describe('The folder to file into, by the name or path a person used; instead of `folderId`. It must exist: an unknown name is refused and lists the folders.'),
    name: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe('The file name in the project; its extension is set to the draft’s own type. Omit to keep the title.'),
    as: z
      .enum(['own', 'revision'])
      .optional()
      .describe('`revision`: the next revision of the document the draft was made from; `own` (default): a separate file.'),
    overChanges: z
      .boolean()
      .optional()
      .describe('Write over a revision a person changed since filing.'),
    changeNote: z
      .string()
      .max(500)
      .optional()
      .describe('With `revision`: what changed, one sentence.'),
  })
  .strict()

export const appFileDraftBodySchema = fileDraftBodySchema.extend({
  release: z.boolean().optional(),
  overNewer: z.enum(['warn', 'accept']).optional(),
})

export const draftPreviewQuerySchema = z.object({
  path: z.string().min(1).max(500),
})
