import { z } from 'zod'
import { sinceSchema } from '@/lib/day-bound'
import { INBOX_ITEM_TYPES } from '@/lib/inbox/inbox-vocabulary'
import { canonicalInboxType, INBOX_LIST_FILTERS, INBOX_LIST_LIMIT } from '@/lib/inbox/types'

export const inboxListQuerySchema = z.object({
  filter: z
    .enum(INBOX_LIST_FILTERS)
    .optional()
    .describe('The slice; `all` (all that is not over) is the default. `requests` and `pending` both read what waits, `later` what is postponed, `done` and `archived` what is over.'),
  type: z
    .preprocess(
      (value) => (typeof value === 'string' ? canonicalInboxType(value) : value),
      z.enum(INBOX_ITEM_TYPES),
    )
    .optional()
    .describe('Only this item type.'),
  projectId: z
    .string()
    .guid()
    .optional()
    .describe('Only items about this project or its conversations and documents.'),
  since: sinceSchema('items that came, changed or, with `done`, were over'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(INBOX_LIST_LIMIT)
    .default(INBOX_LIST_LIMIT)
    .describe(`Page size (default and most ${INBOX_LIST_LIMIT}).`),
  cursor: z.string().min(1).max(200).optional().describe('The previous `nextCursor`.'),
})

export const unreadAnchorsQuerySchema = z.object({
  resourceType: z.literal('document'),
  resourceId: z.string().min(1).max(200),
})

export const markReadSchema = z.union([
  z.object({ itemIds: z.array(z.guid()).min(1).max(INBOX_LIST_LIMIT) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
  z
    .object({
      news: z.literal(true).describe('All the news; what waits and what is archived stay as they are.'),
      upTo: z.iso.datetime().describe('The `updatedAt` of the newest news read. What came later stays unread.'),
    })
    .strict(),
  z
    .object({
      resourceType: z.literal('document'),
      resourceId: z.string().min(1).max(200),
      anchorId: z.string().min(1).max(200),
    })
    .strict(),
  z
    .object({
      resourceType: z.literal('document'),
      resourceId: z.string().min(1).max(200),
      marksSet: z.literal(true),
    })
    .strict(),
  z
    .object({
      resourceType: z.literal('document'),
      resourceId: z.string().min(1).max(200),
      revisionOpened: z.literal(true),
    })
    .strict(),
])

export const archiveAllSchema = z.union([
  z.object({ all: z.literal(true) }).strict(),
  z
    .object({
      news: z.literal(true).describe('Only the news; what waits and what is postponed stay.'),
      upTo: z.iso.datetime().describe('The `updatedAt` of the newest news seen. What came later stays.'),
    })
    .strict(),
  z.object({ itemIds: z.array(z.guid()).min(1).max(200).describe('Exactly these, such as all of one matter or one project.') }).strict(),
])

export const snoozeSchema = z
  .object({ until: z.iso.datetime({ offset: true }).describe('The moment the item comes back, ahead and within a year.') })
  .strict()

export const unarchiveAllSchema = z.object({ archivedAt: z.iso.datetime() }).strict()

export const markUnreadSchema =z.object({ itemIds: z.array(z.guid()).min(1).max(INBOX_LIST_LIMIT) }).strict()
