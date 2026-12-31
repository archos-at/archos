import 'server-only'
import { documentTitle } from '@/lib/documents/display-name'
import { BadRequestError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import { projectsOnServer } from '@/lib/file-server/office-search'
import { newestRevisions } from '@/lib/documents/shown-revision-links'
import { documentReadFamily } from '@/lib/documents/document-status'
import { BACKEND_SEARCH_MAX_COLLECTIONS, fetchGroupedSemanticSearch, type BackendSearchHit, type GroupedSearchFilters } from '@/lib/documents/semantic-search'
import { wikiPagesAmong } from '@/lib/pages/wiki-pages'
import { loadOrganizationDirectory, resolvePeople } from '@/lib/sharing/directory'
import {
  contentKey,
  countDocumentsWithoutDetails,
  documentFacetCounts,
  findsSupersededDocument,
  listCandidateDocuments,
  readReferenceSubject,
  searchDocumentPage,
  type DocumentQuery,
  type DocumentSearchRow,
  type FacetKey,
  type ReferenceTargets,
} from './document-repository'
import { filtersInReach } from './filter-values'
import { narrowReach, reachCollections, reachFor, reachReader, reachShelves, resolveScope, type SearchReach } from './reach'
import {
  SEARCH_KINDS,
  SEARCH_LIMIT_DEFAULT,
  SEARCH_OFFSET_MAX,
  SEARCH_SECTION_PREVIEW,
  setAsideKinds,
  type DayRangeFilters,
  type DocumentFilters,
  type DocumentHit,
  type FacetCount,
  type SearchBody,
  type SearchFacetDimension,
  type SearchKind,
  type SearchResponse,
  type SearchScopeQuery,
  type SearchSection,
  type SearchSort,
  searchShelfOf,
} from './search-wire'
import { searchAnnotations, searchConversations, searchDecisions, searchFolders, searchProjects } from './providers'
import { nameKey, needsDirectory, parseSearchText, resolveSearchText, type ResolvedSearchText, type SearchTextIntent } from './query-syntax'
import { refreshStaleShelves } from './shelf-projection'
import { newestStateFirst } from './newest-revisions'
import { countDocumentsStillReading, listDocumentNameWords, reachesPlanNumbers } from './first-steps-repository'
import { correctedText, initialsOf } from './spelling'

const CONTENT_FILES_PER_COLLECTION = 20
const CONTENT_CANDIDATES = 200
const PREFILTER_MAX_IDS = 1000
const PASSAGE_CHARS = 400
const CONTENT_MIN_CHARS = 3

const ASCENDING_BY_DEFAULT: ReadonlySet<SearchSort> = new Set(['name', 'plan_number', 'plan_index', 'document_type', 'project'])

const FACET_KEYS: Record<SearchFacetDimension, FacetKey> = {
  documentType: 'documentType',
  tag: 'tag',
  project: 'project',
  partyRole: 'partyRole',
  municipality: 'municipality',
  cites: 'cites',
  state: 'status',
  fileType: 'fileType',
  uploader: 'uploader',
  changedFact: 'changedFact',
}

const NO_MATCH_ID = '00000000-0000-0000-0000-000000000000'
const NO_FILE_TYPE = 'none-of'

function narrowList(given: readonly string[] | undefined, understood: readonly string[] | null, none: string): string[] | undefined {
  if (!understood) return given ? [...given] : undefined
  if (!given?.length) return [...understood]
  const both = given.filter((value) => understood.includes(value))
  return both.length > 0 ? both : [none]
}

export function withUnderstoodFilters(filters: DocumentFilters | undefined, resolved: ResolvedSearchText): DocumentFilters | undefined {
  if (resolved.fileTypes.length === 0 && !resolved.projectIds && !resolved.uploaderIds) return filters
  const fileTypes = narrowList(filters?.fileTypes, resolved.fileTypes.length > 0 ? resolved.fileTypes : null, NO_FILE_TYPE)
  const projectIds = narrowList(filters?.projectIds, resolved.projectIds, NO_MATCH_ID)
  const uploadedBy = narrowList(filters?.uploadedBy, resolved.uploaderIds, NO_MATCH_ID)
  return {
    ...filters,
    ...(fileTypes ? { fileTypes } : {}),
    ...(projectIds ? { projectIds } : {}),
    ...(uploadedBy ? { uploadedBy } : {}),
  }
}

export interface UnderstoodSearch {
  body: SearchBody
  resolved: ResolvedSearchText | null
  days: DayRangeFilters | null
}

export async function understandSearch(reach: SearchReach, asked: SearchBody): Promise<UnderstoodSearch> {
  const { filters, days } = filtersInReach(reach, asked.filters)
  const body = filters ? { ...asked, filters } : asked
  const written = body.text?.trim()
  if (!written) return { body, resolved: null, days }
  const parsed = parseSearchText(written)
  const people = needsDirectory(parsed)
    ? [...(await loadOrganizationDirectory(reach.organizationId)).values()].map((person) => ({ userId: person.userId, name: person.name }))
    : []
  const resolved = resolveSearchText(parsed, {
    people,
    projects: reach.projects.map((reached) => ({ id: reached.project.id, name: reached.project.name })),
  })
  return {
    body: { ...body, text: resolved.intent?.plain || undefined, filters: withUnderstoodFilters(body.filters, resolved) },
    resolved,
    days,
  }
}

const holds = (haystack: string, needle: string): boolean => nameKey(haystack).includes(nameKey(needle))

export function keepsContent(hit: Pick<BackendSearchHit, 'snippet'>, intent: SearchTextIntent | null): boolean {
  if (!intent) return true
  return intent.phrases.every((phrase) => holds(hit.snippet, phrase)) && !intent.excluded.some((word) => holds(hit.snippet, word))
}

export function narrowedTo(reach: SearchReach, body: Pick<SearchBody, 'filters'>): SearchReach {
  const projectIds = body.filters?.projectIds ?? []
  return projectIds.length > 0 ? narrowReach(reach, projectIds) : reach
}

export function encodeSearchCursor(kind: SearchKind, offset: number): string {
  return Buffer.from(JSON.stringify({ k: kind, o: offset })).toString('base64url')
}

export function decodeSearchCursor(cursor: string, kind: SearchKind): number {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { k?: unknown; o?: unknown }
    if (parsed.k === kind && typeof parsed.o === 'number' && Number.isInteger(parsed.o) && parsed.o >= 0 && parsed.o <= SEARCH_OFFSET_MAX) {
      return parsed.o
    }
  } catch {
    // Falls through to the refusal: a cursor this API did not write.
  }
  throw new BadRequestError('cursor is not a nextCursor of this search with this single kind')
}

export function documentOrder(body: Pick<SearchBody, 'sort' | 'dir' | 'text'>): { sort: SearchSort; dir: 'asc' | 'desc' } {
  const hasText = Boolean(body.text?.trim())
  const sort = body.sort === 'relevance' && !hasText ? 'added' : (body.sort ?? (hasText ? 'relevance' : 'added'))
  return { sort, dir: body.dir ?? (ASCENDING_BY_DEFAULT.has(sort) ? 'asc' : 'desc') }
}

async function referenceTargets(reach: SearchReach, documentId: string, direction: 'citedBy' | 'citing'): Promise<ReferenceTargets | null> {
  const subject = await readReferenceSubject(reach, documentId)
  if (!subject) return null
  if (direction === 'citing') {
    return { planKeys: subject.planNumberKey ? [subject.planNumberKey] : [], documentTypes: subject.documentType ? [subject.documentType] : [] }
  }
  const planKeys = subject.referenceTokens
    .filter((token) => token.startsWith('plan:'))
    .map((token) => token.slice('plan:'.length).replace(/[\s\-_]+/g, ''))
  const documentTypes = subject.referenceTokens.filter((token) => token.startsWith('document:')).map((token) => token.slice('document:'.length))
  return { planKeys, documentTypes }
}

export async function contentPrefilter(
  reach: SearchReach,
  query: DocumentQuery
): Promise<{ filters: GroupedSearchFilters | undefined } | null> {
  const narrowed = Object.entries(query.filters).some(([key, value]) => key !== 'includeArchived' && value !== undefined)
  if (!narrowed && !query.citedBy && !query.citing && !reach.folderIds) return { filters: undefined }
  const candidates = await listCandidateDocuments(reach, query, PREFILTER_MAX_IDS)
  if (candidates.length === 0) return null
  if (candidates.length <= PREFILTER_MAX_IDS) {
    const names = [...new Set(candidates.flatMap((candidate) => (candidate.filename ? [candidate.filename] : [])))]
    return {
      filters: {
        document_ids: candidates.map((candidate) => candidate.id),
        ...(names.length > 0 ? { file_names: names } : {}),
      },
    }
  }
  const readingTypes = query.filters.documentTypes ?? []
  const refersTo = (query.filters.cites ?? []).slice(0, 8)
  if (readingTypes.length === 0 && refersTo.length === 0) return { filters: undefined }
  return {
    filters: {
      ...(readingTypes.length > 0 ? { reading_types: [...readingTypes] } : {}),
      ...(refersTo.length > 0 ? { refers_to: refersTo } : {}),
    },
  }
}

interface ContentResult {
  hits: BackendSearchHit[] | null
  partial: boolean
  filesCut: boolean
  ms: number
}

const NO_CONTENT: ContentResult = { hits: [], partial: false, filesCut: false, ms: 0 }

function reachesFileLimit(hits: readonly BackendSearchHit[]): boolean {
  const files = new Map<string, number>()
  for (const { collection } of hits) files.set(collection, (files.get(collection) ?? 0) + 1)
  return hits.length >= CONTENT_CANDIDATES || [...files.values()].some((count) => count >= CONTENT_FILES_PER_COLLECTION)
}

async function contentHits(
  reach: SearchReach,
  text: string,
  filters: GroupedSearchFilters | undefined
): Promise<ContentResult> {
  const collections = reachCollections(reach)
  if (collections.length === 0) return NO_CONTENT
  const named = collections.slice(0, BACKEND_SEARCH_MAX_COLLECTIONS)
  const started = performance.now()
  try {
    const { hits, passageLimitReached } = await fetchGroupedSemanticSearch(reach.organizationId, named, text, CONTENT_FILES_PER_COLLECTION, PASSAGE_CHARS, {
      ...(filters ? { filters } : {}),
      purpose: 'workspace_search',
    })
    return { hits, partial: named.length < collections.length, filesCut: passageLimitReached || reachesFileLimit(hits), ms: performance.now() - started }
  } catch (error) {
    if (error instanceof UpstreamError) return { hits: null, partial: true, filesCut: false, ms: performance.now() - started }
    throw error
  }
}

function toDocumentHit(row: DocumentSearchRow, passage: BackendSearchHit | undefined, uploader: string | null, isPage: boolean): DocumentHit {
  return {
    kind: 'document',
    id: row.id,
    name: documentTitle(row),
    filename: row.filename,
    shelf: searchShelfOf(row.scope),
    projectId: row.projectId,
    projectName: row.projectName,
    folderId: row.folderId,
    folderName: row.folderName,
    folderPath: row.folderPath,
    status: row.status,
    contentType: row.contentType,
    uploadedAt: row.createdAt.toISOString(),
    uploadedBy: uploader,
    documentType: row.documentType,
    title: row.title,
    planNumber: row.planNumber,
    planIndex: row.planIndex,
    planDate: row.planDate,
    scale: row.scale,
    documentDate: row.documentDate,
    pageCount: row.pageCount,
    pagesNotRead: row.pagesNotRead,
    superseded: row.superseded,
    changedFacts: row.changedFacts,
    municipality: row.municipality,
    author: row.author,
    matchedOn: [
      ...(row.matchedName ? (['name'] as const) : []),
      ...(row.matchedReading ? (['reading'] as const) : []),
      ...(passage ? ([passage.lexical === false ? 'meaning' : 'content'] as const) : []),
    ],
    passage: passage ? { text: passage.snippet, page: passage.page_number ?? null } : null,
    isPage,
    ...(row.pageIcon ? { pageIcon: row.pageIcon } : {}),
  }
}

function labelFacets(
  reach: SearchReach,
  counts: Record<string, Array<{ value: string; count: number }>>,
  dimensions: readonly SearchFacetDimension[],
  people: ReadonlyMap<string, { name: string | null }>
): Partial<Record<SearchFacetDimension, FacetCount[]>> {
  const projectNames = new Map(reach.projects.map((reached) => [reached.project.id, reached.project.name]))
  const out: Partial<Record<SearchFacetDimension, FacetCount[]>> = {}
  for (const dimension of dimensions) {
    const values = counts[FACET_KEYS[dimension]] ?? []
    if (dimension === 'state') {
      const families = new Map<string, number>()
      for (const { value, count } of values) families.set(documentReadFamily(value), (families.get(documentReadFamily(value)) ?? 0) + count)
      out.state = [...families].map(([value, count]) => ({ value, label: null, count })).sort((a, b) => b.count - a.count)
      continue
    }
    out[dimension] = values.map(({ value, count }) => ({
      value,
      label:
        dimension === 'project'
          ? (projectNames.get(value) ?? null)
          : dimension === 'cites'
            ? value.slice(value.indexOf(':') + 1)
            : dimension === 'uploader'
              ? (people.get(value)?.name ?? null)
              : null,
      count,
    }))
  }
  return out
}

async function rankedContent(
  reach: SearchReach,
  structured: DocumentQuery,
  text: string
): Promise<ContentResult> {
  const prefilter = await contentPrefilter(reach, structured)
  if (!prefilter) return NO_CONTENT
  return contentHits(reach, text, prefilter.filters)
}

export async function structuredQuery(reach: SearchReach, filters: DocumentFilters): Promise<Omit<DocumentQuery, 'text'> | null> {
  const [citedBy, citing] = await Promise.all([
    filters.citedBy ? referenceTargets(reach, filters.citedBy, 'citedBy') : null,
    filters.citing ? referenceTargets(reach, filters.citing, 'citing') : null,
  ])
  if ((filters.citedBy && !citedBy) || (filters.citing && !citing)) return null
  return { filters, citedBy, citing }
}

async function hidesOlder(reach: SearchReach, query: DocumentQuery, nothingCurrent: boolean, intent: SearchTextIntent | null): Promise<boolean> {
  if (await findsSupersededDocument(reach, query)) return true
  const { text } = query
  if (!nothingCurrent || !text || text.text.length < CONTENT_MIN_CHARS) return false
  const everyRevision = { ...query, text: null, filters: { ...query.filters, currentOnly: undefined } }
  const found = ((await rankedContent(reach, everyRevision, text.text)).hits ?? []).filter((hit) => keepsContent(hit, intent))
  if (found.length === 0) return false
  return findsSupersededDocument(reach, {
    ...query,
    text: {
      ...text,
      contentKeys: found.map((hit) => (hit.document_id ? '' : contentKey(hit.collection, hit.file_name))),
      contentIds: found.map((hit) => hit.document_id ?? ''),
    },
  })
}

async function searchDocuments(
  session: AuthorizedSession,
  reach: SearchReach,
  body: SearchBody,
  documents: Omit<DocumentQuery, 'text'> | null,
  page: { limit: number; offset: number; nearProjectId?: string },
  withFacets: boolean,
  resolved: ResolvedSearchText | null = null
): Promise<{ section: SearchSection<DocumentHit>; facets: SearchResponse['facets']; withoutDetails: number | null; contentPartial: boolean; contentFailed?: boolean; contentMs: number }> {
  const missingCount = withFacets ? countDocumentsWithoutDetails(reach, body.filters?.includeArchived === true) : Promise.resolve(null)
  missingCount.catch(() => undefined)
  if (!documents) {
    return {
      section: { hits: [], total: 0, totalIsLowerBound: false, nextCursor: null },
      facets: withFacets ? {} : null,
      withoutDetails: await missingCount,
      contentPartial: false,
      contentMs: 0,
    }
  }
  const text = body.text?.trim() || null
  const intent = resolved?.intent ?? null
  const leaveOut =
    resolved && (resolved.excluded.length > 0 || resolved.excludedFileTypes.length > 0)
      ? { words: resolved.excluded, fileTypes: resolved.excludedFileTypes }
      : undefined
  const structured: DocumentQuery = { ...documents, text: null, ...(leaveOut ? { leaveOut } : {}) }
  const content = text && text.length >= CONTENT_MIN_CHARS ? await rankedContent(reach, structured, text) : NO_CONTENT
  const found = (content.hits ?? []).filter((hit) => keepsContent(hit, intent))
  const similar = found.filter((hit) => hit.lexical === false)
  const passagesById = new Map(
    found.flatMap((hit) => {
      const id = hit.document_id
      return id ? [[id, hit] as const] : []
    })
  )
  const passagesByKey = new Map(
    found.flatMap((hit) => (hit.document_id ? [] : [[contentKey(hit.collection, hit.file_name), hit] as const]))
  )
  const query: DocumentQuery = {
    ...structured,
    text: text
      ? {
          text,
          contentKeys: found.map((hit) => (hit.document_id ? '' : contentKey(hit.collection, hit.file_name))),
          contentIds: found.map((hit) => hit.document_id ?? ''),
          ...(intent
            ? {
                query: intent.query,
                nameTerms: intent.nameTerms,
                phrases: intent.phrases,
                patterns: intent.patterns,
              }
            : {}),
          ...(similar.length > 0
            ? {
                similarIds: similar.flatMap((hit) => (hit.document_id ? [hit.document_id] : [])),
                similarKeys: similar.flatMap((hit) => (hit.document_id ? [] : [contentKey(hit.collection, hit.file_name)])),
              }
            : {}),
        }
      : null,
  }
  const order = documentOrder(body)
  const [result, counts] = await Promise.all([
    searchDocumentPage(reach, query, { ...order, ...page }),
    withFacets ? documentFacetCounts(reach, query, Object.values(FACET_KEYS)) : Promise.resolve(null),
  ])
  const uploaders = (counts?.uploader ?? []).map((entry) => entry.value)
  const [people, newest, pageIds] = await Promise.all([
    resolvePeople(reach.organizationId, [...new Set([...result.rows.map((row) => row.createdBy), ...uploaders])]),
    newestRevisions(session, result.rows, () => reachReader(reach)),
    wikiPagesAmong(reach.organizationId, result.rows),
  ])
  const listed = result.rows.map((row) => {
    const hit = toDocumentHit(
      row,
      passagesById.get(row.id) ??
        (row.matchedContentKey ? passagesByKey.get(contentKey(row.collectionName, row.filename)) : undefined),
      people.get(row.createdBy)?.name ?? null,
      pageIds.has(row.id)
    )
    const newer = newest.get(row.id)
    return newer ? { ...hit, newest: newer } : hit
  })
  const hits = order.sort === 'relevance' ? newestStateFirst(listed) : listed
  const nextOffset = page.offset + hits.length
  const olderHidden = page.offset === 0 && Boolean(query.filters.currentOnly) && (await hidesOlder(reach, query, result.total === 0, intent))
  return {
    section: {
      hits,
      total: result.total,
      totalIsLowerBound: Boolean(text) && (content.partial || content.filesCut),
      nextCursor: nextOffset < result.total && nextOffset <= SEARCH_OFFSET_MAX ? encodeSearchCursor('document', nextOffset) : null,
      ...(text ? { similar: result.similar ?? 0 } : {}),
      ...(olderHidden ? { olderHidden } : {}),
    },
    facets: counts ? labelFacets(reach, counts, Object.keys(FACET_KEYS) as SearchFacetDimension[], people) : null,
    withoutDetails: await missingCount,
    contentPartial: content.partial,
    contentFailed: content.hits === null,
    contentMs: content.ms,
  }
}

function sectionOf<T extends SearchResponse['sections'][SearchKind]>(
  kind: SearchKind,
  result: { hits: NonNullable<T>['hits']; total: number; totalIsLowerBound?: boolean; olderHidden?: boolean },
  offset: number
): NonNullable<T> {
  const next = offset + result.hits.length
  return {
    hits: result.hits,
    total: result.total,
    totalIsLowerBound: result.totalIsLowerBound === true,
    nextCursor: next < result.total && next <= SEARCH_OFFSET_MAX ? encodeSearchCursor(kind, next) : null,
    ...(result.olderHidden ? { olderHidden: true } : {}),
  } as NonNullable<T>
}

async function stillReadingOrUnknown(reach: SearchReach, includeArchived: boolean): Promise<number | null> {
  try {
    return await countDocumentsStillReading(reach, includeArchived)
  } catch (error) {
    console.warn('[search] could not count the documents still being read', error)
    return null
  }
}

async function projectsOnServerOrNone(session: AuthorizedSession, reach: SearchReach): Promise<number> {
  return (await bestEffort('projects on the office’s server', () => projectsOnServer(session, reach.projects.map(({ project }) => project))))?.length ?? 0
}

async function planNumbersKnown(reach: SearchReach, includeArchived: boolean): Promise<boolean> {
  try {
    return await reachesPlanNumbers(reach, includeArchived)
  } catch (error) {
    console.warn('[search] could not tell whether the documents carry plan numbers', error)
    return false
  }
}

async function suggestedText(reach: SearchReach, text: string, filters: DocumentFilters, kinds: readonly SearchKind[]): Promise<string | null> {
  const initials = initialsOf(text)
  if (initials.length === 0) return null
  const names = [...(await listDocumentNameWords(reach, filters, initials)), ...reach.projects.flatMap(({ project }) => project.name.split(/\s+/))]
  const suggestion = correctedText(text, names)
  if (!suggestion) return null
  if (kinds.includes('project') && searchProjects(reach, suggestion, { limit: 1, offset: 0 }).total > 0) return suggestion
  if (!kinds.includes('document')) return null
  const query: DocumentQuery = { filters, text: { text: suggestion, contentKeys: [] }, citedBy: null, citing: null }
  const { total } = await searchDocumentPage(reach, query, { sort: 'relevance', dir: 'desc', limit: 1, offset: 0 })
  return total > 0 ? suggestion : null
}

export interface SearchTiming {
  totalMs: number
  sqlMs: number
  contentMs: number
}

export async function runSearch(session: AuthorizedSession, scopeQuery: SearchScopeQuery, body: SearchBody): Promise<SearchResponse> {
  return (await runTimedSearch(session, scopeQuery, body)).response
}

export async function runTimedSearch(
  session: AuthorizedSession,
  scopeQuery: SearchScopeQuery,
  written: SearchBody
): Promise<{ response: SearchResponse; timing: SearchTiming }> {
  const started = performance.now()
  const scope = resolveScope(scopeQuery)
  const reached = await reachFor(session, scope)
  const { body, resolved, days } = await understandSearch(reached, written)
  const reach = narrowedTo(reached, body)
  const kinds = SEARCH_KINDS.filter((kind) => !body.kinds || body.kinds.includes(kind))
  const single = kinds.length === 1
  if (body.cursor && !single) throw new BadRequestError('A cursor pages one kind: ask with kinds set to that kind alone')
  const offset = body.cursor ? decodeSearchCursor(body.cursor, kinds[0]) : 0
  const limit = body.limit ?? SEARCH_LIMIT_DEFAULT
  const pageFor = (kind: SearchKind) => ({ limit: single || kind === 'document' ? limit : Math.min(limit, SEARCH_SECTION_PREVIEW), offset, ...(body.nearProjectId ? { nearProjectId: body.nearProjectId } : {}) })
  const text = body.text?.trim() || null
  const setAside = setAsideKinds(body)
  const searched = kinds.filter((kind) => !setAside[kind])
  const documents = searched.includes('document') || searched.includes('annotation') ? await structuredQuery(reach, body.filters ?? {}) : null

  const reading = offset === 0 && searched.includes('document') ? stillReadingOrUnknown(reach, body.filters?.includeArchived === true) : Promise.resolve(0)
  const beside = text !== null && offset === 0 && searched.includes('document') ? projectsOnServerOrNone(session, reach) : Promise.resolve(0)
  const freshness = refreshStaleShelves(reach.organizationId, reachShelves(reach))
  const sections: SearchResponse['sections'] = {}
  let facets: SearchResponse['facets'] = null
  let withoutDetails: number | null = null
  let contentPartial = false
  let contentFailed = false
  let contentMs = 0
  await Promise.all(
    searched.map(async (kind) => {
      if (kind === 'document') {
        const found = await searchDocuments(session, reach, body, documents, pageFor(kind), body.facets !== false && offset === 0, resolved)
        sections.document = found.section
        facets = found.facets
        withoutDetails = found.withoutDetails
        contentPartial = found.contentPartial
        contentFailed = found.contentFailed === true
        contentMs = found.contentMs
        return
      }
      if (kind === 'annotation') {
        if (!text && !body.annotationFilters) return
        sections.annotation = documents
          ? sectionOf('annotation', await searchAnnotations(reach, text, body.annotationFilters ?? {}, documents, pageFor(kind)), offset)
          : sectionOf('annotation', { hits: [], total: 0 }, offset)
        return
      }
      if (!text) return
      if (kind === 'decision') sections.decision = sectionOf('decision', await searchDecisions(session, reach, text, pageFor(kind)), offset)
      if (kind === 'folder') sections.folder = sectionOf('folder', await searchFolders(reach, text, pageFor(kind)), offset)
      if (kind === 'project') sections.project = sectionOf('project', searchProjects(reach, text, pageFor(kind)), offset)
      if (kind === 'conversation') {
        sections.conversation = sectionOf('conversation', await searchConversations(session, reach, text, pageFor(kind)), offset)
      }
    })
  )
  const nothing = Object.values(sections).every((section) => section.total === 0 && !section.olderHidden)
  const emptyAnswer = text !== null && offset === 0 && nothing
  const [suggestion, planNumbers] = await Promise.all([
    emptyAnswer && !resolved?.parts.length ? suggestedText(reach, text, body.filters ?? {}, searched) : null,
    emptyAnswer && searched.includes('document') ? planNumbersKnown(reach, body.filters?.includeArchived === true) : null,
  ])
  const response: SearchResponse = {
    scope,
    setAside,
    sections,
    facets,
    withoutDetails,
    stillReading: await reading,
    ...(suggestion ? { suggestion } : {}),
    ...(planNumbers === null ? {} : { planNumbersKnown: planNumbers }),
    building: (await freshness).building,
    contentPartial,
    ...(contentFailed ? { contentFailed } : {}),
    ...(resolved ? { understood: { parts: resolved.parts, terms: resolved.terms } } : {}),
    ...(days ? { days } : {}),
    ...((await beside) > 0 ? { projectsOnServer: await beside } : {}),
  }
  const totalMs = performance.now() - started
  return { response, timing: { totalMs, contentMs, sqlMs: Math.max(0, totalMs - contentMs) } }
}

export function serverTimingHeader(timing: SearchTiming): string {
  const dur = (ms: number) => Math.round(ms * 10) / 10
  return `sql;dur=${dur(timing.sqlMs)}, content;dur=${dur(timing.contentMs)}, total;dur=${dur(timing.totalMs)}`
}

export async function listSearchDocumentsForExport(
  session: AuthorizedSession,
  scopeQuery: SearchScopeQuery,
  body: SearchBody,
  max: number
): Promise<{ scope: SearchReach['scope']; hits: DocumentHit[] }> {
  const reached = await reachFor(session, resolveScope(scopeQuery))
  const { body: understood, resolved } = await understandSearch(reached, body)
  const reach = narrowedTo(reached, understood)
  const documents = await structuredQuery(reach, understood.filters ?? {})
  const { section } = await searchDocuments(
    session,
    reach,
    { ...understood, cursor: undefined },
    documents,
    { limit: max + 1, offset: 0 },
    false,
    resolved
  )
  if (section.hits.length > max) {
    throw new UnprocessableError(`A plan list carries at most ${max} documents; narrow the search with a filter.`, {
      reason: 'too-many-documents',
    })
  }
  return { scope: reach.scope, hits: section.hits }
}
