import { z } from 'zod'
import { shelfSelectorFields } from '@/lib/documents/shelf-scope'
import { PAGE_BLOCK_SYNTAX } from './block-syntax'
import { isPageIcon } from './page-icon'
import { MAX_PAGE_CHARACTERS, MAX_PAGE_TITLE } from './page-limits'

export { MAX_PAGE_CHARACTERS, MAX_PAGE_TITLE }
export const MAX_TEXT_EDITS = 50
export const MAX_INSERTS = 20

export const LEFT_OUT_KINDS = ['page', 'folder', 'database', 'file', 'embed', 'transcript', 'person', 'property', 'icon', 'style'] as const
export interface LeftOut {
  readonly kind: (typeof LEFT_OUT_KINDS)[number]
  readonly name: string
  readonly source?: string
}

const pageIcon = z.string().refine(isPageIcon, 'An icon is one emoji.')

const pageMarkdown = z.string().max(MAX_PAGE_CHARACTERS)

export const PAGE_STANDINGS = ['settled', 'typing', 'agent_edit', 'draft', 'in_review'] as const
export type PageStanding = (typeof PAGE_STANDINGS)[number]
export const settlesByItself = (standing: PageStanding): boolean => standing === 'typing' || standing === 'agent_edit'

export const pageHoldSchema = z.object({ kind: z.string(), term: z.string().optional() })
export type PageHold = z.infer<typeof pageHoldSchema>

export const createPageRequestSchema = z
  .object({
    ...shelfSelectorFields,
    title: z.string().trim().min(1).max(MAX_PAGE_TITLE).describe('What the page is called, without an extension.'),
    folderId: z.string().uuid().nullable().optional().describe('A folder id from folder-list; left out, the parent page’s folder or the shelf’s root.'),
    parentId: z.string().uuid().optional().describe('The page this one is made in; both on one shelf.'),
    markdown: pageMarkdown.optional().describe(`Its first text, without the title. From Notion: the whole text its fetch answered, <page …> and its tags included, unchanged. ${PAGE_BLOCK_SYNTAX}`),
    icon: pageIcon.optional().describe('One emoji it is known by, shown wherever the page is; left out, the one the taken-over page has.'),
    screeningRelease: z
      .enum(['name'])
      .optional()
      .describe('Send "name" only when a reviewer released this page’s name from the upload screening.'),
  })
  .strict()
export type CreatePageRequest = z.infer<typeof createPageRequestSchema>

export const arrangePageRequestSchema = z
  .object({
    parentId: z.string().uuid().nullable().optional().describe('The page it goes into, on the same shelf; null takes it out of the page it is in.'),
    icon: pageIcon.nullable().optional().describe('One emoji, shown wherever the page is; null takes it off.'),
  })
  .strict()
  .refine(({ parentId, icon }) => parentId !== undefined || icon !== undefined, 'Send `parentId`, `icon` or both.')
export type ArrangePageRequest = z.infer<typeof arrangePageRequestSchema>

export const savePageRequestSchema = z.object({ markdown: pageMarkdown, ifMatch: z.string().min(1) }).strict()
export type SavePageRequest = z.infer<typeof savePageRequestSchema>

const textPart = z.string().min(1).max(MAX_PAGE_CHARACTERS)

export const textEditSchema = z
  .object({
    oldText: textPart.describe('Exact text from `markdown`, line breaks included, with enough around it to occur once.'),
    newText: z.string().max(MAX_PAGE_CHARACTERS).describe('What replaces it; empty takes it out.'),
    replaceAll: z.boolean().optional().describe('Change every occurrence of `oldText`.'),
  })
  .strict()
export type TextEdit = z.infer<typeof textEditSchema>

const lineOfThePage = z.string().trim().min(1).max(MAX_PAGE_CHARACTERS)

export const pageInsertSchema = z
  .object({
    markdown: textPart.describe(`Whole blocks. ${PAGE_BLOCK_SYNTAX}`),
    position: z.enum(['start', 'end']).optional().describe('Exactly one of `position`, `before` and `after` says where.'),
    before: lineOfThePage.optional().describe('A line of the text, or its first words if no other line starts so: the new blocks go above the block it is in.'),
    after: lineOfThePage.optional().describe('The same, for below it. List items sent beside a list item join its list; a table row goes in with `edits`.'),
  })
  .strict()
  .refine(({ position, before, after }) => [position, before, after].filter((place) => place !== undefined).length === 1, 'Say where with exactly one of `position`, `before` or `after`.')
export type PageInsert = z.infer<typeof pageInsertSchema>

export const editPageRequestSchema = z
  .object({
    edits: z.array(textEditSchema).min(1).max(MAX_TEXT_EDITS).optional().describe('Replacements, in order; for a change inside what is there.'),
    insert: z.array(pageInsertSchema).min(1).max(MAX_INSERTS).optional().describe('New blocks, in order, after the `edits`.'),
    wholeText: textPart.optional().describe('Replaces everything the page says, so send it alone and only to rewrite all of it.'),
  })
  .strict()
  .refine(({ edits, insert, wholeText }) => edits !== undefined || insert !== undefined || wholeText !== undefined, 'Send `edits`, `insert` or `wholeText`.')
  .refine(({ edits, insert, wholeText }) => wholeText === undefined || (edits === undefined && insert === undefined), '`wholeText` replaces everything, so it goes without `edits` and `insert`.')
export type EditPageRequest = z.infer<typeof editPageRequestSchema>

const ifMatch = z.string().min(1)

export const decidePageEditRequestSchema = z.discriminatedUnion('act', [
  z.object({ act: z.literal('undo'), ifMatch }).strict(),
  z.object({ act: z.literal('bring_back'), versionId: z.guid(), ifMatch }).strict(),
])
export type DecidePageEdit = z.infer<typeof decidePageEditRequestSchema>

export const agentEditSchema = z.object({
  versionId: z.string(),
  beforeVersionId: z.string().nullable().describe('What the page said before the agent wrote; null where it said nothing.'),
})
export type AgentEdit = z.infer<typeof agentEditSchema>

export const pageRefSchema = z.object({ id: z.string(), title: z.string(), href: z.string(), icon: z.string().nullable() })
export type PageRef = z.infer<typeof pageRefSchema>

export const pageViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  icon: z.string().nullable(),
  filename: z.string(),
  scope: z.string(),
  projectId: z.string().nullable(),
  folderId: z.string().nullable(),
  markdown: z.string(),
  contentHash: z.string(),
  standing: z.enum(PAGE_STANDINGS),
  draftVersionId: z.string().nullable(),
  agentEdit: agentEditSchema.nullable().describe('Set as long as the agent wrote the newest text.'),
  held: z.array(pageHoldSchema),
  mayEdit: z.boolean(),
  editedAt: z.string().nullable(),
  editedBy: z.string().nullable(),
  parent: pageRefSchema.nullable(),
  siblings: z.array(pageRefSchema),
  children: z.array(pageRefSchema),
  links: z.array(pageRefSchema),
  linksCut: z.boolean().optional().describe('The page links to more documents than links holds, so one missing there may still be open to the reader.'),
  linkedFrom: z.array(pageRefSchema),
})
export type PageView = z.infer<typeof pageViewSchema>

export const editRefusalSchema = z.object({ reason: z.string(), message: z.string() })
export type EditRefusal = z.infer<typeof editRefusalSchema>

export const readPageSchema = pageViewSchema.extend({
  href: z.string(),
  editRefusal: editRefusalSchema.nullable(),
})
export type ReadPage = z.infer<typeof readPageSchema>

export const pageSavedSchema = pageViewSchema.pick({ id: true, contentHash: true, standing: true, held: true, draftVersionId: true, editedAt: true, editedBy: true })
export type PageSaved = z.infer<typeof pageSavedSchema>

export const PAGE_CHANGED = 'page_changed'

export const pageConflictSchema = z.object({
  reason: z.literal(PAGE_CHANGED),
  markdown: z.string(),
  contentHash: z.string(),
  standing: z.enum(PAGE_STANDINGS),
})

export const pageRenditionQuerySchema = z.object({
  versionId: z.guid().optional().describe('A version of the page (document-version-list). Without it, the page as it stands now.'),
})
