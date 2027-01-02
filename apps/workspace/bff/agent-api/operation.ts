import type { TaskChoices } from '@/lib/tasks/brief'
import type { GeneratedContent } from './ai-generated-meta'
import type { z } from 'zod'
import type { HandoverAct } from './handover-wire'
import type { KnownFeatureFlag } from '@/lib/authz/feature-flags'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { OperationInput, OperationResult } from './dispatch'
import { isRecord } from './json-record'

export type BodyEncoding = 'json' | 'multipart' | 'raw'

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export type RouteHandler = (
  request: Request,
  context?: { params?: Promise<Record<string, string | string[]>> },
) => Promise<Response>

export type RouteModule = Partial<Record<HttpMethod, RouteHandler>>

export const AGENT_DOMAINS = [
  'projects',
  'documents',
  'folders',
  'mail',
  'review',
  'conversations',
  'collaboration',
  'tasks',
  'skills',
  'knowledge',
  'bim',
  'organization',
  'platform',
] as const

export type AgentDomain = (typeof AGENT_DOMAINS)[number]

export interface AskedInWords {
  readonly wants: string
  readonly what: string
}

export interface AgentOperation {
  readonly name: string
  readonly domain: AgentDomain
  readonly summary: string
  readonly description: string
  readonly method: HttpMethod
  readonly path: `/api/${string}`
  readonly load: () => Promise<RouteModule>
  readonly params?: z.ZodObject
  readonly query?: z.ZodObject
  readonly body?: z.ZodType
  readonly unshownFields?: readonly string[]
  /** Secrets of the answer: the first call has them, the copy kept for a repeat does not. */
  readonly shownOnce?: readonly string[]
  readonly bodyEncoding?: BodyEncoding
  readonly binaryResponse?: readonly string[]
  /** What a script-run call leaves out means here, where it differs from a direct call. */
  readonly scriptDefaults?: OperationExample
  readonly readOnly?: boolean
  readonly startsModel?: true
  readonly destructive?: boolean
  readonly personDecides?: true
  readonly personDecidesWhen?: (input: OperationInput) => boolean
  readonly handedOverAs?: HandoverAct
  readonly handsOverOnlyWhen?: (input: OperationInput) => boolean
  readonly preparesWrite?: (answer: unknown, input: OperationInput) => PreparedWrite | null
  readonly proposedOnceAs?: (input: OperationInput) => string | undefined
  readonly takesWithout?: true
  readonly withChoices?: (body: unknown, choices: TaskChoices) => unknown
  readonly onlyAskerDecides?: true
  readonly endsProposal?: (result: OperationResult) => ProposalEnd
  readonly onDismissed?: (session: AuthorizedSession, input: OperationInput) => Promise<void>
  readonly keepsAnswerOnProposal?: true
  readonly needsYes?: (session: AuthorizedSession, input: OperationInput) => Promise<string | null>
  readonly checkBeforeAsking?: (session: AuthorizedSession, input: OperationInput) => Promise<unknown>
  readonly askedInWords?: (session: AuthorizedSession, input: OperationInput) => Promise<AskedInWords | null>
  readonly idempotent?: boolean
  readonly ifMatchHeader?: true
  readonly examples?: readonly OperationExample[]
  readonly sensitivity?: Sensitivity
  readonly feature?: KnownFeatureFlag
  readonly requiresPersonConfirmation?: PersonConfirmation
  readonly spansProjects?: SpansProjects
  readonly selfJudged?: true
  readonly ownProjectOnly?: true
  readonly links?: LinkKind
  readonly generatedContent?: GeneratedContent
  readonly tier?: OperationTier
  readonly shelfSelector?: ShelfSelector
  readonly flatNames?: FlatNames
  readonly picturesIn?: (answer: unknown) => PicturedAnswer
  readonly outsideFields?: readonly string[]
  readonly outsideAnswer?: (body: unknown) => OutsideAnswer | null
}

export const MAX_OUTSIDE_ANSWER_CHARS = 200_000

/** What a service outside the workspace said when the operation ran: other people's words, never the workspace's own. */
export interface OutsideAnswer {
  readonly from: string
  readonly tool: string
  readonly text: string
  readonly failed: boolean
  readonly cut: boolean
}

export interface PicturedAnswer {
  readonly pictures: readonly { readonly mimeType: string; readonly base64: string }[]
  readonly rest: unknown
}

export type ProposalEnd = { as: 'done' } | { as: 'failed'; reason: string } | { as: 'waiting' }

export interface PreparedWrite {
  readonly operation: string
  readonly input: OperationInput
  readonly summary?: string
}

export type FlatNames = { readonly [place in `${'params' | 'query' | 'body'}.${string}`]?: string }

export interface ShelfSelector {
  readonly in: 'query' | 'body' | 'fields'
  readonly required: boolean
  readonly scopeRequired?: true
}

export type OperationTier = 'code'

export type LinkKind = 'project' | 'document' | 'task-run' | 'conversation' | 'inbound-mail'

export type SpansProjects = 'always' | 'unlessScoped'

export interface OperationExample {
  readonly params?: Record<string, string>
  readonly query?: Record<string, unknown>
  readonly body?: unknown
}

export interface PersonConfirmation {
  readonly decideAt: (input: OperationInput) => `/app/${string}`
}

export const SENSITIVITIES = ['access', 'secret', 'control'] as const
export type Sensitivity = (typeof SENSITIVITIES)[number]

export interface ToolAnnotations {
  readonly title: string
  readonly readOnlyHint: boolean
  readonly destructiveHint: boolean
  readonly idempotentHint: boolean
  readonly openWorldHint: false
}

export const OFFICE_SHELF = 'office_shelf'

export const PERSONAL_SHELF = 'personal'

export type ShelfKind = 'project' | 'office' | 'personal'

const OWN_SHELF_ROUTES = '/api/personal-shelf/'

export function servesOwnShelf(op: Pick<AgentOperation, 'path'>): boolean {
  return op.path.startsWith(OWN_SHELF_ROUTES)
}

export interface ShelfRoutes {
  readonly summary: string
  readonly project: AgentOperation
  readonly office: AgentOperation
  readonly personal?: AgentOperation
}

export type VariantRoutes = AgentOperation | ShelfRoutes

export interface MergedOperation<
  N extends string = string,
  V extends Readonly<Record<string, VariantRoutes>> = Readonly<Record<string, VariantRoutes>>,
> {
  readonly name: N
  readonly domain: AgentDomain
  readonly summary: string
  readonly description: string
  readonly discriminator: string
  readonly defaultValue?: string
  readonly variants: V
  readonly valueText?: { readonly [value in keyof V]?: string }
}

export type DoorOperation = AgentOperation | MergedOperation

export function isMerged(op: DoorOperation): op is MergedOperation {
  return 'variants' in op
}

export function isShelfRoutes(routes: VariantRoutes): routes is ShelfRoutes {
  return 'project' in routes && 'office' in routes
}

export function shelvesOf(routes: ShelfRoutes): readonly (readonly [ShelfKind, AgentOperation])[] {
  return [['project', routes.project], ['office', routes.office], ...(routes.personal ? [['personal', routes.personal] as const] : [])]
}

export function shelfArgumentOf(shelf: ShelfKind | undefined): string | undefined {
  return shelf === 'office' ? OFFICE_SHELF : shelf === 'personal' ? PERSONAL_SHELF : undefined
}

export function routesOf(routes: VariantRoutes): readonly AgentOperation[] {
  return isShelfRoutes(routes) ? shelvesOf(routes).map(([, route]) => route) : [routes]
}

export function variantRoutesOf(op: MergedOperation): readonly AgentOperation[] {
  return Object.values(op.variants).flatMap(routesOf)
}

export function annotationsOf(op: DoorOperation, values?: readonly string[]): ToolAnnotations {
  if (isMerged(op)) return mergedAnnotations(op, values)
  return routeAnnotations(op)
}

export function isCodeTier(routes: VariantRoutes): boolean {
  return routesOf(routes).some((route) => route.tier === 'code')
}

export function descriptionOf(op: MergedOperation, values: readonly string[]): string {
  const said = values.flatMap((value) => op.valueText?.[value] ?? [])
  return [op.description, ...said].join(' ')
}

export function codeValuesOf(op: MergedOperation, values: readonly string[]): string[] {
  return values.filter((value) => isCodeTier(op.variants[value] as VariantRoutes))
}

export function isCodeOperation(op: DoorOperation, values?: readonly string[]): boolean {
  if (!isMerged(op)) return op.tier === 'code'
  const shown = values ?? Object.keys(op.variants)
  return shown.length > 0 && codeValuesOf(op, shown).length === shown.length
}

export const CODE_MODE_LINE = 'It runs only from code mode: name the operation in a script-run script and call it there, not directly. search-operations with `code: true` lists it.'

export function isDestructiveVariant(routes: VariantRoutes): boolean {
  return routesOf(routes).some((route) => routeAnnotations(route).destructiveHint)
}

export function destructiveWhen(op: MergedOperation, values: readonly string[]): string | undefined {
  const destructive = values.filter((value) => isDestructiveVariant(op.variants[value] as VariantRoutes))
  return destructive.length > 0 && destructive.length < values.length ? `${op.discriminator}: ${destructive.join(', ')}` : undefined
}

function mergedAnnotations(op: MergedOperation, values: readonly string[] = Object.keys(op.variants)): ToolAnnotations {
  const each = values.flatMap((value) => routesOf(op.variants[value] as VariantRoutes)).map(routeAnnotations)
  return {
    title: op.summary,
    readOnlyHint: each.every((annotations) => annotations.readOnlyHint),
    destructiveHint: each.some((annotations) => annotations.destructiveHint),
    idempotentHint: each.every((annotations) => annotations.idempotentHint),
    openWorldHint: false,
  }
}

function routeAnnotations(op: AgentOperation): ToolAnnotations {
  const readOnlyHint = op.readOnly ?? op.method === 'GET'
  return {
    title: op.summary,
    readOnlyHint,
    destructiveHint:
      op.sensitivity !== undefined ||
      op.requiresPersonConfirmation !== undefined ||
      (!readOnlyHint && (op.destructive ?? op.method === 'DELETE')),
    idempotentHint: readOnlyHint || (op.idempotent ?? (op.method === 'PUT' || op.method === 'DELETE')),
    openWorldHint: false,
  }
}

export function pathParams(path: string): string[] {
  return [...path.matchAll(/\[(?:\.\.\.)?([^\]]+)\]/g)].map((match) => match[1] as string)
}

function mergeSlot(defaults: unknown, given: unknown): unknown {
  if (!isRecord(defaults)) return given
  if (given === undefined) return defaults
  if (!isRecord(given)) return given
  const merged: Record<string, unknown> = { ...defaults, ...given }
  for (const [key, value] of Object.entries(defaults)) {
    if (isRecord(value) && isRecord(given[key])) merged[key] = { ...value, ...given[key] }
  }
  return merged
}

export function withInputDefaults<T extends OperationExample>(input: T, defaults: OperationExample | undefined): T {
  if (!defaults) return input
  return {
    ...input,
    ...(defaults.params ? { params: mergeSlot(defaults.params, input.params) as Record<string, string> } : {}),
    ...(defaults.query ? { query: mergeSlot(defaults.query, input.query) as Record<string, unknown> } : {}),
    ...(defaults.body ? { body: mergeSlot(defaults.body, input.body) } : {}),
  }
}
