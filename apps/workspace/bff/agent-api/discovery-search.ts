import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { PRODUCT_NAME } from '@/lib/brand'
import { LEGACY_AGENT_KIND } from '@/lib/legacy-agent-kind'
import { type SearchableOperation, nameCoverageOf, objectsNoOperationKnows, operationScorer, searchWordGroups, stemSearchWord } from '@/lib/text/operation-search'
import { AGENT_OPERATIONS, DOOR_OPERATIONS } from './catalog'
import { describedForSearch } from './discovery-describe'
import { routeDescription } from './discovery-input-schema'
import { failure, said } from './discovery-results'
import { foundText } from './print'
import {
  type DoorOperation,
  type MergedOperation,
  type VariantRoutes,
  annotationsOf,
  codeValuesOf,
  descriptionOf,
  destructiveWhen,
  isCodeOperation,
  isMerged,
  routesOf,
} from './operation'
import { variantKey } from './variants'
import { canSee, doorOfPrincipal, isOnDoor, visibleBackendOperations, visibleDomains, visibleOperations, visibleVariants } from './policy'
import type { AgentPrincipal } from './principal'
import { SCRIPT_RUN, offersScriptRun } from './script-run-offer'
import { type McpCallContext, recordOperationCalled } from './telemetry'

export const DEFAULT_SEARCH_LIMIT = 10
export const MAX_SEARCH_LIMIT = 50
export const MAX_SEARCH_QUERY_LENGTH = 200

interface Hit {
  name: string
  summary: string
  domain: string
  readOnly: boolean
  destructive: boolean
  destructiveWhen?: string
  codeOnly?: true
  codeOnlyWhen?: string
  score: number
}

export interface SearchScope {
  readonly code: boolean
  readonly query: string
}

const NO_CODE: SearchScope = { code: false, query: '' }

function namesOf(op: DoorOperation): string[] {
  if (!isMerged(op)) return [op.name]
  return [op.name, ...Object.values(op.variants).flatMap((routes) => routesOf(routes as VariantRoutes).map((route) => route.name))]
}

function asksFor(scope: SearchScope, op: DoorOperation): boolean {
  if (scope.code) return true
  const query = scope.query.trim().toLowerCase()
  return query !== '' && namesOf(op).includes(query)
}

function rankedValues(principal: AgentPrincipal, op: MergedOperation, scope: SearchScope): string[] {
  const values = visibleVariants(principal, op)
  if (asksFor(scope, op)) return values
  const code = new Set(codeValuesOf(op, values))
  return values.filter((value) => !code.has(value))
}

function searchable(principal: AgentPrincipal) {
  return { catalog: visibleOperations(principal), backend: visibleBackendOperations(principal) }
}

export function searchableValues(principal: AgentPrincipal, scope: SearchScope = NO_CODE): string[] {
  const { catalog, backend } = searchable(principal)
  return [
    ...catalog.flatMap((op) => (isMerged(op) ? rankedValues(principal, op, scope).map((value) => variantKey(op.name, value)) : [op.name])),
    ...backend.map((op) => op.name),
  ]
}

const MERGED_TEXTS = new WeakMap<MergedOperation, Map<string, SearchableOperation>>()

function searchTextOf(principal: AgentPrincipal, op: SearchableOperation | MergedOperation, scope: SearchScope): SearchableOperation {
  if (!('variants' in op)) return op
  const values = rankedValues(principal, op, scope)
  const texts = MERGED_TEXTS.get(op) ?? new Map<string, SearchableOperation>()
  MERGED_TEXTS.set(op, texts)
  const key = values.join(' ')
  const text = texts.get(key) ?? mergedText(op, values)
  texts.set(key, text)
  return text
}

function mergedText(op: MergedOperation, values: readonly string[]): SearchableOperation {
  const variants = values.map((value) => op.variants[value] as VariantRoutes)
  return {
    name: [op.name, ...variants.flatMap(routesOf).map((route) => route.name)].join(' '),
    summary: [op.summary, ...variants.map((routes) => routes.summary)].join('. '),
    description: [descriptionOf(op, values), ...variants.map(routeDescription)].join(' '),
  }
}

const WHOLE_TEXTS = new WeakMap<MergedOperation, SearchableOperation>()

function wholeTextOf(op: MergedOperation): SearchableOperation {
  const text = WHOLE_TEXTS.get(op) ?? mergedText(op, Object.keys(op.variants))
  WHOLE_TEXTS.set(op, text)
  return text
}

const VARIANT_TEXTS = new WeakMap<VariantRoutes, SearchableOperation>()

function variantTextsOf(principal: AgentPrincipal, op: MergedOperation, scope: SearchScope): SearchableOperation[] {
  return rankedValues(principal, op, scope).map((value) => {
    const routes = op.variants[value] as VariantRoutes
    const text = VARIANT_TEXTS.get(routes) ?? {
      name: [op.name, value, ...routesOf(routes).map((route) => route.name)].join(' '),
      summary: routes.summary,
      description: routeDescription(routes),
    }
    VARIANT_TEXTS.set(routes, text)
    return text
  })
}

const BEST_VARIANT_WEIGHT = 0.25

function scorerFor(ctx: McpCallContext, query: string, scope: SearchScope = NO_CODE): (op: SearchableOperation | MergedOperation) => number {
  const { catalog, backend } = searchable(ctx.principal)
  const textOf = (op: SearchableOperation | MergedOperation) => searchTextOf(ctx.principal, op, scope)
  const score = operationScorer(query, [...catalog.map(textOf), ...backend])
  return (op) => {
    const whole = score(textOf(op))
    if (whole === 0) return 0
    const best = 'variants' in op ? Math.max(0, ...variantTextsOf(ctx.principal, op, scope).map(score)) : whole
    return whole + BEST_VARIANT_WEIGHT * best
  }
}

function inDomain(principal: AgentPrincipal, op: DoorOperation, domain: string, scope: SearchScope): boolean {
  if (op.domain === domain) return true
  if (!isMerged(op)) return false
  return rankedValues(principal, op, scope).some((value) => routesOf(op.variants[value] as VariantRoutes).some((route) => route.domain === domain))
}

function codeMarks(principal: AgentPrincipal, op: DoorOperation, scope: SearchScope): Pick<Hit, 'codeOnly' | 'codeOnlyWhen'> {
  if (!asksFor(scope, op)) return {}
  if (!isMerged(op)) return op.tier === 'code' ? { codeOnly: true } : {}
  const values = visibleVariants(principal, op)
  if (isCodeOperation(op, values)) return { codeOnly: true }
  const code = codeValuesOf(op, values)
  return code.length > 0 ? { codeOnlyWhen: `${op.discriminator}: ${code.join(', ')}` } : {}
}

function ranksBy(principal: AgentPrincipal, op: DoorOperation, scope: SearchScope): boolean {
  return asksFor(scope, op) || !isCodeOperation(op, isMerged(op) ? visibleVariants(principal, op) : undefined)
}

function catalogHit(principal: AgentPrincipal, op: DoorOperation, score: number, scope: SearchScope): Hit {
  const values = isMerged(op) ? visibleVariants(principal, op) : undefined
  const annotations = annotationsOf(op, values)
  const when = isMerged(op) && values ? destructiveWhen(op, values) : undefined
  return {
    name: op.name,
    summary: op.summary,
    domain: op.domain,
    readOnly: annotations.readOnlyHint,
    destructive: annotations.destructiveHint,
    ...(when ? { destructiveWhen: when } : {}),
    ...codeMarks(principal, op, scope),
    score,
  }
}

export function rank(ctx: McpCallContext, query: string, domain: string | undefined, code = false): Hit[] {
  const scope: SearchScope = { code, query }
  const score = scorerFor(ctx, query, scope)
  const coverage = nameCoverageOf(query)
  const offered = searchable(ctx.principal)
  const catalog: Hit[] = offered.catalog
    .filter((op) => ranksBy(ctx.principal, op, scope))
    .filter((op) => !domain || inDomain(ctx.principal, op, domain, scope))
    .map((op) => catalogHit(ctx.principal, op, score(op), scope))
  const backend: Hit[] = offered.backend
    .filter((op) => !domain || op.domain === domain)
    .map((op) => ({
      name: op.name,
      summary: op.summary,
      domain: op.domain,
      readOnly: op.annotations.readOnlyHint,
      destructive: op.annotations.destructiveHint,
      score: score(op),
    }))
  return [...catalog, ...backend]
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || coverage(b.name) - coverage(a.name))
}

function searchInput(principal: AgentPrincipal) {
  const domains = visibleDomains(doorOfPrincipal(principal)) as [string, ...string[]]
  return z.object({
    query: z.string().max(MAX_SEARCH_QUERY_LENGTH),
    domain: z.enum(domains).optional(),
    limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).optional(),
    code: z.boolean().optional(),
  })
}

export const SENSITIVE_MATCH_NOTE =
  'An operation that changes who may do what, a credential or a security control matches this request, and it ' +
  'is not offered to you: none of the operations listed does that. Tell the person to make that change in ' + PRODUCT_NAME + ' themselves.'

function sensitiveMatchOutranks(ctx: McpCallContext, query: string, domain: string | undefined, best: number): boolean {
  const score = scorerFor(ctx, query)
  return AGENT_OPERATIONS.some(
    (op) =>
      op.sensitivity !== undefined &&
      isOnDoor(op.name, doorOfPrincipal(ctx.principal)) &&
      (!domain || op.domain === domain) &&
      !canSee(ctx.principal, op) &&
      score(op) > 0 &&
      score(op) >= best,
  )
}

const OWN_NAME = new RegExp(`\\b(?:${PRODUCT_NAME}|${LEGACY_AGENT_KIND})\\b`, 'gi')

function objectsUnknown(ctx: McpCallContext, query: string): string[] {
  const door = doorOfPrincipal(ctx.principal)
  const offered = [...DOOR_OPERATIONS.filter((op) => namesOf(op).some((name) => isOnDoor(name, door))), ...visibleBackendOperations(ctx.principal)]
  const asked = query.replaceAll(OWN_NAME, '')
  return objectsNoOperationKnows(asked, offered.map((op) => ('variants' in op ? wholeTextOf(op) : op)))
}

export function nothingMatched(ctx: McpCallContext, unknown: readonly string[] = []): string {
  const visible = new Set(visibleBackendOperations(ctx.principal).map((op) => op.name))
  for (const op of visibleOperations(ctx.principal)) visible.add(op.name)
  const readers = CONTENT_READERS.filter(({ name }) => visible.has(name)).map(({ name, what }) => `${name} (${what})`)
  const retry = 'try other words (the catalog is English), drop the domain filter, or call report-missing-operation.'
  const nothing = unknown.length > 0 ? `No operation here knows ${unknown.map((word) => `“${word}”`).join(' or ')}.` : 'Nothing matched.'
  if (readers.length === 0) return `${nothing} Try ${retry.slice(4)}`
  return (
    `${nothing} ` +
    "The catalog lists actions, not what documents say: for a question about a document's or " +
    `the law's content, call ${readers.join(', or ')}. Otherwise ${retry}`
  )
}

const CONTENT_READERS = [
  { name: 'knowledge-search', what: 'quotable passages from the project, the office and the building-law corpus' },
  { name: 'law-lookup', what: 'a provision of Austrian law' },
  { name: 'agent-ask', what: PRODUCT_NAME + ' answers it with sources' },
] as const

export function clearMatch(hits: readonly Hit[], query: string): Hit | null {
  const [first, second] = hits
  if (!first || query.trim() === '') return null
  const named = hits.find((hit) => hit.name === query.trim().toLowerCase())
  if (named) return named
  if (!second) return first
  if (first.score >= 2 * second.score) return first
  const coverage = nameCoverageOf(query)
  if (first.score >= second.score && coverage(first.name) > coverage(second.name)) return first
  return null
}

const FILES_ASKED_FOR_ALONE: ReadonlySet<string> = new Set(['powerpoint', 'pptx', 'presentation', 'deck', 'slide', 'docx', 'xlsx'])

const FILES_ASKED_FOR_WITH_A_VERB: ReadonlySet<string> = new Set(['word', 'excel', 'spreadsheet', 'pdf', 'report'])

const MAKING_VERBS = ['creat', 'mak', 'build', 'generat', 'writ', 'produc'] as const

export function asksToMakeAFile(query: string): boolean {
  const words = searchWordGroups(query).flat()
  const names = (set: ReadonlySet<string>) => words.some((word) => set.has(word) || set.has(stemSearchWord(word)))
  if (names(FILES_ASKED_FOR_ALONE)) return true
  return names(FILES_ASKED_FOR_WITH_A_VERB) && words.some((word) => MAKING_VERBS.some((verb) => word.startsWith(verb)))
}

const LOOK_FIRST =
  'To make the file (PowerPoint, Word, Excel, PDF), read the office’s look first: design-system-get `view: resolved` ' +
  'answers its slots and rules; `view: one` adds its fonts and compiled files.'

export function makingAFileHint(principal: AgentPrincipal): string {
  if (offersScriptRun(principal)) {
    return (
      `${LOOK_FIRST} Then write the file in a ${SCRIPT_RUN} script, with the format skill’s own scripts under ` +
      '/workspace/skills/pptx/ (docx, xlsx, pdf) or pptxgenjs, docx, exceljs, pdf-lib; the run answers the file as a ' +
      'resource item or a download link, and document-upload files it into a project.'
    )
  }
  if (principal.credential === 'turn') {
    return `${LOOK_FIRST} Then make it with the execute tool, as the making-files skill says, and show it to the person.`
  }
  return `${LOOK_FIRST} ${SCRIPT_RUN} is not offered on this connection: make it with your own tools in that look, and file it with document-upload.`
}

const EDIT_WORDS: ReadonlySet<string> = new Set(['move', 'delete', 'remove', 'draw', 'edit', 'resize', 'rotate', 'widen', 'shift', 'add', 'set', 'place', 'change', 'update'])

const GEOMETRY_WORDS: ReadonlySet<string> = new Set(['wall', 'door', 'window', 'column', 'stair', 'line', 'linework', 'geometry', 'opening', 'polyline'])

const DRAWING_WORDS: ReadonlySet<string> = new Set(['drawing', 'floor', 'section', 'cad', 'dxf', 'dwg'])

const KEPT_BESIDE_A_DRAWING: ReadonlySet<string> = new Set(['annotation', 'comment', 'issue', 'review', 'note', 'folder', 'document', 'file', 'schedule'])

export function asksToEditADrawing(query: string): boolean {
  const groups = searchWordGroups(query)
  if (groups.some(([said = '']) => KEPT_BESIDE_A_DRAWING.has(stemSearchWord(said)))) return false
  const words = groups.flat()
  const names = (set: ReadonlySet<string>) => words.some((word) => set.has(word) || set.has(stemSearchWord(word)))
  return names(EDIT_WORDS) && names(GEOMETRY_WORDS) && names(DRAWING_WORDS)
}

const ON_A_DRAWING = ['document-look', 'drawing-measure', 'annotation-create'] as const

export const NO_DRAWING_EDIT_NOTE =
  'No operation edits what a drawing draws (a wall, an opening, a line): a drawing is read, measured and marked up here, ' +
  '(drawing-change only corrects the rooms read from one), and the change is made in the person’s CAD tool. What exists: document-look shows a page, drawing-measure measures it ' +
  '(when listed), annotation-create marks the place for the person, and document-upload files the revised drawing as the next ' +
  'revision. Call report-missing-operation if the work needs editing the drawing itself.'

export const LIVE_MODEL_NOTE =
  'When the person has the model open in Archicad, cad-change changes it there: read the elements with cad-read, preview, and the person ' +
  'accepts. A filed drawing is not edited: document-look shows it, drawing-measure measures it (when listed), and annotation-create marks the place.'

function drawingEditMiss(ctx: McpCallContext, startedAt: number, domain: string | undefined): CallToolResult {
  const found = rank(ctx, 'look measure drawing annotation change open Archicad model', domain)
  const live = found.some((hit) => hit.name === 'cad-change')
  const pointed = [...(live ? ['cad-change'] : []), ...ON_A_DRAWING].flatMap((name) => found.filter((hit) => hit.name === name)).map(({ score: _score, ...hit }) => hit)
  recordOperationCalled(ctx, { operation: 'search-operations', domain: domain ?? null, decision: 'run', status: 200, startedAt })
  const answer = { total: pointed.length, operations: pointed.map((hit) => ({ ...hit })), next: live ? LIVE_MODEL_NOTE : NO_DRAWING_EDIT_NOTE }
  return said(foundText(answer), answer)
}

export function hiddenCodeMatchNote(ctx: McpCallContext, query: string, domain: string | undefined, plain: readonly Hit[]): string | null {
  if (query.trim() === '') return null
  const shown = new Map(plain.map((hit) => [hit.name, hit.score]))
  const best = plain[0]?.score ?? 0
  const hit = rank(ctx, query, domain, true).find(
    (found) => (found.codeOnly || found.codeOnlyWhen) && found.score > (shown.get(found.name) ?? 0) && found.score >= best,
  )
  if (!hit) return null
  const what = hit.codeOnlyWhen ? `${hit.name} (${hit.codeOnlyWhen})` : hit.name
  return `${what} matches better but runs only from code mode: search again with \`code: true\`, or name it in a ${SCRIPT_RUN} script.`
}

const SCRIPT_TOGETHER =
  `If the work takes another call as well, put them all in one ${SCRIPT_RUN} script instead (\`await tools.project_list({ … })\`, the name with _ for -).`

export function searchOperations(ctx: McpCallContext, args: unknown): CallToolResult {
  const startedAt = Date.now()
  const parsed = searchInput(ctx.principal).safeParse(args)
  if (!parsed.success) return failure(`search-operations: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
  const { query, domain, limit = DEFAULT_SEARCH_LIMIT, code = false } = parsed.data
  if (asksToEditADrawing(query)) return drawingEditMiss(ctx, startedAt, domain)
  const unknown = objectsUnknown(ctx, query)
  const hits = unknown.length > 0 ? [] : rank(ctx, query, domain, code)
  const shown = hits.slice(0, limit).map(({ score: _score, ...hit }) => hit)
  recordOperationCalled(ctx, { operation: 'search-operations', domain: domain ?? null, decision: 'run', status: 200, startedAt })
  const hidden = query.trim() !== '' && unknown.length === 0 && sensitiveMatchOutranks(ctx, query, domain, hits[0]?.score ?? 0)
  const clear = hidden ? null : clearMatch(hits.slice(0, limit), query)
  const match = clear ? describedForSearch(ctx, clear.name) : null
  const alone =
    shown.length === 0
      ? nothingMatched(ctx, unknown)
      : match
        ? 'Call call-operation with the clear match, or describe-operation for another.'
        : 'Call call-operation with the name; call describe-operation first when you do not know its input.'
  const next = shown.length > 0 && offersScriptRun(ctx.principal) ? `${alone} ${SCRIPT_TOGETHER}` : alone
  const codeNote = code || unknown.length > 0 ? null : hiddenCodeMatchNote(ctx, query, domain, hits)
  const notes = [
    ...(hidden ? [SENSITIVE_MATCH_NOTE] : []),
    ...(codeNote ? [codeNote] : []),
    ...(asksToMakeAFile(query) ? [makingAFileHint(ctx.principal)] : []),
    next,
  ]
  const found = { total: hits.length, operations: shown.map((hit) => ({ ...hit })), ...(match ? { match } : {}), next: notes.join(' ') }
  return said(foundText(found), found)
}
