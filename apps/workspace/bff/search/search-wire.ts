import type { NewestRevision } from '@/lib/documents/revision-links'
import { z } from 'zod'
import { ME } from '@/lib/auth/me'
import { dayBoundSchema } from '@/lib/day-bound'
import { ANNOTATION_KINDS, ANNOTATION_STATUSES } from '@/lib/annotations/types'
import { DOSSIER_DOCUMENT_TYPES, DOSSIER_FACT_KEYS, DOSSIER_PARTY_ROLES } from '@/lib/documents/dossier'
import { ALLOWED_TAGS } from '@/lib/documents/tag-vocabulary'
import type { DecisionStanding } from '@/lib/project-decisions/vocabulary'
import type { SearchSyntaxPart } from './query-syntax'

export type { SearchSyntaxPart, SearchSyntaxPartKind } from './query-syntax'

export const SEARCH_KINDS = ['document', 'decision', 'annotation', 'folder', 'project', 'conversation'] as const
export type SearchKind = (typeof SEARCH_KINDS)[number]

export const SEARCH_READ_STATES = ['readable', 'reading', 'failed', 'held', 'unindexed'] as const

export const SEARCH_SORTS = [
  'relevance',
  'name',
  'added',
  'plan_number',
  'plan_index',
  'plan_date',
  'document_date',
  'document_type',
  'page_count',
  'project',
  'scale',
  'folder',
  'status',
  'author',
] as const
export type SearchSort = (typeof SEARCH_SORTS)[number]

export const SEARCH_LIMIT_DEFAULT = 25
export const SEARCH_LIMIT_MAX = 100
export const SEARCH_SECTION_PREVIEW = 5
export const SEARCH_OFFSET_MAX = 5000

const FACT_KEYS: ReadonlySet<string> = new Set(DOSSIER_FACT_KEYS)
const factKeyName = z
  .string()
  .refine((key): key is (typeof DOSSIER_FACT_KEYS)[number] => FACT_KEYS.has(key), 'not a fact key')
  .describe('A fact key, as the facts filter names them.')

const shortText = z.string().trim().min(1).max(120)

export const factFilterSchema = z
  .object({
    key: z.enum(DOSSIER_FACT_KEYS),
    equals: shortText.optional().describe('Folded like the documents: for building_class "GK 4", "IV" and "4" are one value.'),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
  })
  .refine((fact) => fact.equals !== undefined || fact.min !== undefined || fact.max !== undefined, {
    message: 'A fact filter needs equals, min or max',
  })
export type FactFilter = z.infer<typeof factFilterSchema>

export const partyFilterSchema = z
  .object({
    role: z.enum(DOSSIER_PARTY_ROLES).optional(),
    name: shortText.optional().describe('A part of the name, any case.'),
  })
  .refine((party) => party.role !== undefined || party.name !== undefined, { message: 'A party filter needs role or name' })

const dateRange = z
  .object({ from: dayBoundSchema.optional(), to: dayBoundSchema.optional() })
  .describe('Inclusive days, each YYYY-MM-DD or days back from today such as -7d.')
  .refine((range) => range.from !== undefined || range.to !== undefined, { message: 'A date range needs from or to' })

export const documentFiltersSchema = z.object({
  documentTypes: z.array(z.enum(DOSSIER_DOCUMENT_TYPES)).max(24).optional().describe('What the document is, as ingestion read it.'),
  tags: z
    .array(z.string().refine((tag) => ALLOWED_TAGS.has(tag), 'not a controlled tag'))
    .max(20)
    .optional()
    .describe('Controlled tags: document kind and OIB discipline.'),
  planNumber: shortText.optional().describe('Drawing number prefix; spaces, hyphens, case ignored.'),
  planIndex: z.array(shortText).max(20).optional(),
  planDate: dateRange.optional(),
  scale: z.array(shortText).max(20).optional().describe('Scale as the title block writes it, e.g. "1:100".'),
  currentOnly: z.boolean().optional().describe('No newer revision replaces it.'),
  parties: z.array(partyFilterSchema).max(8).optional(),
  place: shortText.optional().describe('Part of address, municipality or state.'),
  municipalities: z.array(shortText).max(20).optional().describe('Municipality as the facet names it, any case.'),
  projectIds: z.array(z.guid()).max(50).optional().describe('Only these projects (within the scope).'),
  facts: z.array(factFilterSchema).max(8).optional(),
  cites: z
    .array(shortText)
    .max(8)
    .optional()
    .describe('Cited norm ("EN 1992-1-1"), law ("§ 33"), drawing ("EP-05") or `kind:key` token.'),
  citedBy: z.guid().optional().describe('Documents this document references.'),
  citing: z.guid().optional().describe('Documents referencing this document.'),
  documentDate: dateRange.optional(),
  uploaded: dateRange.optional(),
  photographed: dateRange.optional(),
  uploadedBy: z.array(z.string().max(100)).max(20).optional().describe(`Uploader user ids; \`${ME}\` is the caller.`),
  states: z.array(z.enum(SEARCH_READ_STATES)).max(5).optional(),
  incompleteRead: z.boolean().optional().describe('Has unread pages.'),
  factsChanged: z.boolean().optional().describe('States facts differently from the revision it replaced.'),
  changedFacts: z.array(factKeyName).max(DOSSIER_FACT_KEYS.length).optional().describe('Facts changed against the replaced revision.'),
  fileTypes: z
    .array(z.string().regex(/^[a-z0-9]{1,8}$/))
    .max(12)
    .optional()
    .describe('Extensions: pdf, dwg, ifc.'),
  pages: z.object({ min: z.number().int().min(0).optional(), max: z.number().int().min(0).optional() }).optional(),
  includeArchived: z.boolean().optional(),
})
export type DocumentFilters = z.infer<typeof documentFiltersSchema>

export const DAY_RANGE_FILTERS = ['planDate', 'documentDate', 'uploaded', 'photographed'] as const satisfies readonly (keyof DocumentFilters)[]
export type DayRange = z.infer<typeof dateRange>
export type DayRangeFilters = Partial<Record<(typeof DAY_RANGE_FILTERS)[number], DayRange>>

export const annotationFiltersSchema = z.object({
  statuses: z.array(z.enum(ANNOTATION_STATUSES)).max(4).optional().describe('Default: open and proposed.'),
  kinds: z.array(z.enum(ANNOTATION_KINDS)).max(4).optional(),
  assignedToMe: z.boolean().optional(),
  createdByMe: z.boolean().optional(),
})
export type AnnotationFilters = z.infer<typeof annotationFiltersSchema>

export const searchBodySchema = z.object({
  text: z
    .string()
    .trim()
    .max(500)
    .optional()
    .describe(
      'Matches names, what documents are and say (with the page), decisions of a project, annotations, folders, projects, conversations. Write it in the language of the documents. ' +
        'Every word must be in a name for it to count as a name match. Understood syntax: `*.ifc`, `.pdf` or `typ:dwg` (file type), ' +
        '`*` inside a word (wildcard on names, e.g. `EP-0*`), `"exact phrase"`, `-word` (leave out), `projekt:Name` (project), ' +
        '`von Name` (uploaded by a member of the office). The answer’s `understood` names what was read as syntax.'
    ),
  kinds: z.array(z.enum(SEARCH_KINDS)).min(1).max(SEARCH_KINDS.length).optional().describe('Default: every kind.'),
  filters: documentFiltersSchema.optional().describe('Narrow documents and their annotations; other kinds are then set aside (`setAside`).'),
  annotationFilters: annotationFiltersSchema.optional().describe('Narrow annotations; other kinds are then set aside.'),
  nearProjectId: z
    .guid()
    .optional()
    .describe('Among equally good matches, this project’s come first. The scope stays as it is.'),
  sort: z.enum(SEARCH_SORTS).optional().describe('Default: relevance with text, else added.'),
  dir: z.enum(['asc', 'desc']).optional(),
  limit: z.number().int().min(1).max(SEARCH_LIMIT_MAX).optional(),
  cursor: z.string().max(200).optional().describe('The nextCursor of a previous answer with the same question and one kind.'),
  facets: z.boolean().optional().describe('Count the documents per filter value. Default true.'),
})
export type SearchBody = z.infer<typeof searchBodySchema>

export const SEARCH_SCOPES = ['office', 'project', 'office_shelf', 'personal', 'office_and_own'] as const

export type SearchShelf = 'project' | 'office_shelf' | 'personal'

export const searchShelfOf = (scope: string): SearchShelf =>
  scope === 'office_shelf' || scope === 'personal' ? scope : 'project'

export const searchScopeQuerySchema = z.object({
  scope: z
    .enum(SEARCH_SCOPES)
    .optional()
    .describe('Default `office`: every shared shelf. `personal`: the caller’s own. `office_and_own`: both.'),
  projectId: z.guid().optional(),
  folderId: z.guid().optional().describe('A folder of the project or the office shelf, its subfolders included.'),
})
export type SearchScopeQuery = z.infer<typeof searchScopeQuerySchema>

export type SearchScope =
  | { kind: 'office'; withOwn?: true }
  | { kind: 'project'; projectId: string; folderId?: string }
  | { kind: 'office_shelf'; folderId?: string }
  | { kind: 'personal'; folderId?: string }

export interface SearchPassage {
  text: string
  page: number | null
}

export interface DocumentHit {
  kind: 'document'
  id: string
  name: string
  filename: string
  shelf: SearchShelf
  projectId: string | null
  projectName: string | null
  folderId: string | null
  folderName: string | null
  folderPath: string
  status: string
  contentType: string | null
  uploadedAt: string
  uploadedBy: string | null
  documentType: string | null
  title: string | null
  planNumber: string | null
  planIndex: string | null
  planDate: string | null
  scale: string | null
  documentDate: string | null
  pageCount: number | null
  pagesNotRead: number | null
  superseded: boolean
  /** A newer state of the same sheet nobody confirmed yet: the hit is listed as current, and says so. */
  newest?: NewestRevision | null
  changedFacts: Array<{ key: string; before: string | null; after: string | null; page: number | null }>
  municipality: string | null
  author: string | null
  matchedOn: Array<'name' | 'reading' | 'content' | 'meaning'>
  passage: SearchPassage | null
  /** Whether the office writes in it. */
  isPage: boolean
  pageIcon?: string
}

export interface DecisionHit {
  kind: 'decision'
  id: string
  projectId: string
  projectName: string
  number: number
  statement: string
  standing: DecisionStanding
  folder: string | null
  appliesTo: string | null
  day: string
  excerpt: string | null
}

export interface AnnotationHit {
  kind: 'annotation'
  id: string
  documentId: string
  documentName: string
  shelf: SearchShelf
  projectId: string | null
  projectName: string | null
  annotationKind: string
  status: string
  excerpt: string
  assigneeUserId: string | null
  createdAt: string
}

export interface FolderHit {
  kind: 'folder'
  id: string
  name: string
  shelf: SearchShelf
  projectId: string | null
  projectName: string | null
  excerpt: string | null
}

export interface ProjectHit {
  kind: 'project'
  id: string
  name: string
  status: string
  excerpt: string | null
}

export interface ConversationHit {
  kind: 'conversation'
  id: string
  title: string
  excerpt: string | null
  /** The message the excerpt quotes, where a link to the hit lands. */
  messageId: string | null
  projectId: string | null
  projectName: string | null
  updatedAt: string
}

export type SearchHit = DocumentHit | DecisionHit | AnnotationHit | FolderHit | ProjectHit | ConversationHit

export interface SearchSection<T extends SearchHit = SearchHit> {
  hits: T[]
  total: number
  totalIsLowerBound: boolean
  nextCursor: string | null
  similar?: number
  olderHidden?: boolean
}

export interface SearchUnderstood {
  parts: SearchSyntaxPart[]
  terms: string[]
}

export interface FacetCount {
  value: string
  label: string | null
  count: number
}

export const SEARCH_FACET_DIMENSIONS = [
  'documentType',
  'tag',
  'project',
  'partyRole',
  'municipality',
  'cites',
  'state',
  'fileType',
  'uploader',
  'changedFact',
] as const
export type SearchFacetDimension = (typeof SEARCH_FACET_DIMENSIONS)[number]

export type SetAsideReason = 'document_filters' | 'annotation_filters'

export function narrowsDocuments(filters: DocumentFilters | undefined): boolean {
  if (!filters) return false
  return Object.entries(filters).some(([key, value]) => {
    if (key === 'projectIds' || key === 'includeArchived' || key === 'currentOnly') return false
    if (Array.isArray(value)) return value.length > 0
    if (value !== null && typeof value === 'object') return Object.values(value).some((bound) => bound !== undefined)
    return value !== undefined && value !== false
  })
}

export function narrowsAnnotations(filters: AnnotationFilters | undefined): boolean {
  if (!filters) return false
  return Boolean(filters.statuses?.length || filters.kinds?.length || filters.assignedToMe || filters.createdByMe)
}

export function setAsideKinds(
  body: Pick<SearchBody, 'text' | 'kinds' | 'filters' | 'annotationFilters'>
): Partial<Record<SearchKind, SetAsideReason>> {
  const byDocument = narrowsDocuments(body.filters)
  const byAnnotation = narrowsAnnotations(body.annotationFilters)
  const hasText = Boolean(body.text?.trim())
  const out: Partial<Record<SearchKind, SetAsideReason>> = {}
  for (const kind of SEARCH_KINDS) {
    if (body.kinds && !body.kinds.includes(kind)) continue
    if (kind === 'annotation') continue
    if (kind === 'document') {
      if (byAnnotation) out.document = 'annotation_filters'
      continue
    }
    if (!hasText) continue
    if (byDocument) out[kind] = 'document_filters'
    else if (byAnnotation) out[kind] = 'annotation_filters'
  }
  return out
}

export interface SearchResponse {
  scope: SearchScope
  setAside: Partial<Record<SearchKind, SetAsideReason>>
  sections: {
    document?: SearchSection<DocumentHit>
    decision?: SearchSection<DecisionHit>
    annotation?: SearchSection<AnnotationHit>
    folder?: SearchSection<FolderHit>
    project?: SearchSection<ProjectHit>
    conversation?: SearchSection<ConversationHit>
  }
  facets: Partial<Record<SearchFacetDimension, FacetCount[]>> | null
  withoutDetails: number | null
  stillReading: number | null
  suggestion?: string
  planNumbersKnown?: boolean
  building: string[]
  contentPartial: boolean
  contentFailed?: boolean
  understood?: SearchUnderstood
  days?: DayRangeFilters
  /** Projects in reach whose folders lie on the office’s server too. That was not searched here. */
  projectsOnServer?: number
}

export const searchExportQuerySchema = searchScopeQuerySchema.extend({
  format: z.enum(['csv', 'xlsx']).describe('csv for a spreadsheet in a German locale (semicolon), xlsx for Excel.'),
})

export const openRecordOf = <Schema extends z.ZodType>(schema: Schema) =>
  z.record(z.string(), z.unknown()).transform((value, ctx): z.output<Schema> => {
    const parsed = schema.safeParse(value)
    if (parsed.success) return parsed.data
    for (const issue of parsed.error.issues) ctx.addIssue({ ...issue })
    return z.NEVER
  })

export const searchBodyInputSchema = openRecordOf(searchBodySchema).describe(
  'The question: the body of workspace-search (text, kinds, filters, sort, dir); kinds and paging are ignored.'
)

export const SUGGEST_DIMENSIONS = ['party', 'place', 'cites', 'scale', 'planNumber', 'planIndex', 'fact'] as const
export type SuggestDimension = (typeof SUGGEST_DIMENSIONS)[number]

export const SUGGEST_LIMIT = 10

export const documentFiltersInputSchema = openRecordOf(documentFiltersSchema).describe('workspace-search filters; the dimension’s own is ignored.')

export const suggestBodySchema = z
  .object({
    dimension: z.enum(SUGGEST_DIMENSIONS),
    prefix: z
      .string()
      .trim()
      .max(120)
      .optional()
      .describe('Start of any word; case and accents ignored.'),
    role: z.enum(DOSSIER_PARTY_ROLES).optional().describe('party only.'),
    factKey: factKeyName.optional().describe('Needed for fact.'),
    filters: documentFiltersInputSchema.optional(),
  })
  .refine((body) => body.dimension !== 'fact' || body.factKey !== undefined, { message: 'dimension fact needs factKey', path: ['factKey'] })
export type SuggestBody = z.infer<typeof suggestBodySchema>

export interface SuggestResponse {
  dimension: SuggestDimension
  values: FacetCount[]
}
