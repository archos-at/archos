import { isUuid } from '@/lib/ids'
import type { Shelf, SourceKind, SourceSignal } from '@/lib/source-kinds'
import { modernizeLane } from '@/lib/source-kinds'
import { modernizeTurnEventKey, modernizeTurnEventValueName } from './legacy-turn-event'
import type { RetrievalLedger } from './message-retrieval-ledger'
import { sanitizeRetrievalLedger } from './message-retrieval-ledger'
import { sanitizeQuoteStamps, type QuoteStamp } from './message-quote-stamps'
import { sanitizeMeasure, type StoredMeasure } from './message-measure'
import { sanitizeFilesNotRead, type FileNotRead } from './files-not-read'
import { sanitizeOpenModel, type StoredOpenModel } from './message-open-model'
import { sanitizeConfidenceCheck, type ConfidenceCheck } from './confidence-check'
import { isChatEffort, type ChatEffort } from '@/lib/reasoning-settings/catalog'
import { isRecord } from '@/lib/agent-api/json-record'
import { cappedText, oneOf } from './metadata-values'

export const STEP_KINDS = [
  'status',
  'retrieval',
  'sources',
  'tool',
  'skill',
  'clarification',
  'look',
  'action',
  'todos',
] as const
export type StepKind = (typeof STEP_KINDS)[number]

export const ACTION_VERBS = [
  'search',
  'list',
  'read',
  'look',
  'lookup',
  'law',
  'web',
  'model',
  'workspace',
  'measure',
] as const
export type ActionVerb = (typeof ACTION_VERBS)[number]

export const TODO_STATUSES = ['pending', 'in_progress', 'completed'] as const
export type TodoStatus = (typeof TODO_STATUSES)[number]

export interface StoredTodo {
  text: string
  status: TodoStatus
}

export const ACTION_STATUSES = ['running', 'ok', 'empty', 'error'] as const
export type ActionStatus = (typeof ACTION_STATUSES)[number]

export const ACTION_FAILURES = ['unavailable', 'unreachable', 'busy', 'unclear', 'misfit', 'not_open', 'other_model', 'not_answering'] as const
export type ActionFailure = (typeof ACTION_FAILURES)[number]

export const ACTION_MODES = ['meaning', 'exact', 'regex'] as const
export type ActionMode = (typeof ACTION_MODES)[number]

export const ACTION_MOUNTS = ['project', 'office', 'personal', 'chat', 'law', 'decisions', 'server', 'estate'] as const
export type ActionMount = (typeof ACTION_MOUNTS)[number]

export interface StoredActionCounts {
  hits?: number
  documents?: number
  searched?: number
  files?: number
  folders?: number
  items?: number
}

export interface StoredAction {
  verb: ActionVerb
  status: ActionStatus
  query?: string
  mode?: ActionMode
  target?: string
  operation?: string
  title?: string
  documentId?: string
  connectorId?: string
  connectorTool?: string
  pages?: string
  shelf?: string
  mount?: ActionMount
  incomplete?: boolean
  missing?: boolean
  proposed?: boolean
  failure?: ActionFailure
  openModel?: StoredOpenModel
  counts?: StoredActionCounts
  measure?: StoredMeasure
  elapsedMs?: number
}

export interface StoredTurnEvent {
  key: string
  values?: Record<string, string>
  reason?: string
  tools?: string[]
}

export interface TraceSourceHit {
  name: string
  title?: string
  detail?: string
  shelf?: Shelf
  round?: number
}

export interface TraceLaneCard {
  key: string
  label: string
  hitCount: number
  sources: TraceSourceHit[]
  kind?: SourceKind
  signal: SourceSignal
}

/** What a subagent was asked, and what it reported beyond its one sentence. */
export interface StoredSubagent {
  brief?: string
  report?: string
}

export interface StoredThinkingStep {
  id: string
  userMessageId: string
  timestamp: string
  isComplete: boolean
  kind: StepKind
  scope?: 'deep'
  turnEvent?: StoredTurnEvent
  traceLanes?: TraceLaneCard[]
  round?: number
  tool?: string
  skill?: string
  slot?: string
  detail?: Record<string, StepDetailValue>
  action?: StoredAction
  todos?: StoredTodo[]
  callId?: string
  subagentRunId?: string
  subagent?: StoredSubagent
}

export type StepDetailValue = string | number | boolean | string[]

export type AnswerConfidenceCappedReason = (typeof CAPPED_REASONS)[number]

export type TruncationReason = (typeof TRUNCATION_REASONS)[number]

export type AnswerDegradedReason = (typeof ANSWER_DEGRADED_REASONS)[number]

export interface MessageProvenance {
  thinkingSteps?: StoredThinkingStep[]
  answerConfidence?: 'low' | 'medium' | 'high'
  answerConfidenceCappedReason?: AnswerConfidenceCappedReason
  answerConfidenceReason?: string
  routingDecision?: 'meta' | 'shallow' | 'deep' | 'error'
  escalationReason?: string
  answerDurationMs?: number
  reasoningEffort?: ChatEffort
  skillsActivated?: string[]
  skillsHidden?: string[]
  citationsRemoved?: { count: number; reasons: string[] }
  filesNotRead?: FileNotRead[]
  researchTruncated?: true
  stopped?: true
  interrupted?: true
  truncationReason?: TruncationReason
  degradedReasons?: AnswerDegradedReason[]
  deepResearchJobId?: string
  retrievalLedger?: RetrievalLedger
  quoteStamps?: QuoteStamp[]
  confidenceCheck?: ConfidenceCheck
  answerConfidenceVersion?: 1 | 2
  confidencePending?: true
  lookupFoundNothing?: true
  restsOnRecords?: true
}

/** What the browser alone knows of a turn; the rest arrives on the wire under these keys. */
type BrowserProvenance = 'thinkingSteps' | 'answerDurationMs'

export const PROVENANCE_WIRE_KEYS = {
  answerConfidence: 'answer_confidence',
  answerConfidenceCappedReason: 'answer_confidence_capped_reason',
  answerConfidenceReason: 'answer_confidence_reason',
  routingDecision: 'routing_decision',
  escalationReason: 'escalation_reason',
  reasoningEffort: 'reasoning_effort',
  skillsActivated: 'skills_activated',
  skillsHidden: 'skills_hidden',
  citationsRemoved: 'citations_removed',
  filesNotRead: 'files_not_read',
  researchTruncated: 'research_truncated',
  stopped: 'stopped',
  interrupted: 'interrupted',
  truncationReason: 'truncation_reason',
  degradedReasons: 'degraded_reasons',
  deepResearchJobId: 'deep_research_job_id',
  retrievalLedger: 'retrieval_ledger',
  quoteStamps: 'quote_stamps',
  confidenceCheck: 'confidence_check',
  answerConfidenceVersion: 'answer_confidence_version',
  confidencePending: 'confidence_pending',
  lookupFoundNothing: 'lookup_found_nothing',
  restsOnRecords: 'rests_on_records',
} as const satisfies Record<Exclude<keyof MessageProvenance, BrowserProvenance>, string>

export const ANSWER_PROVENANCE_FIELDS = [
  ...(Object.keys(PROVENANCE_WIRE_KEYS) as Array<keyof typeof PROVENANCE_WIRE_KEYS>),
  'answerDurationMs',
] as const satisfies readonly (keyof MessageProvenance)[]

export const STEER_SLOT = 'steer'
export const MAX_THINKING_STEPS = 600
export const MAX_THINKING_STEPS_READ = 4 * MAX_THINKING_STEPS
const DROP_ORDER: Readonly<Record<StepKind, number>> = {
  status: 0,
  tool: 0,
  skill: 1,
  clarification: 1,
  retrieval: 1,
  look: 1,
  action: 2,
  sources: 2,
  todos: 2,
}
const dropTier = (step: StoredThinkingStep): number =>
  step.slot === STEER_SLOT ? DROP_ORDER.action : step.kind === 'status' && step.id.startsWith('subagent:') ? DROP_ORDER.action : DROP_ORDER[step.kind]
const MAX_REASON_CHARS = 600
const MAX_REMOVED_REASONS = 20
const MAX_REMOVED_REASON_CHARS = 120
const MAX_ANSWER_DURATION_MS = 7 * 24 * 60 * 60 * 1000
const MAX_SKILLS = 20
const MAX_SKILL_CHARS = 80
const MAX_TRACE_LANES = 40
const MAX_TURN_EVENT_KEY_CHARS = 64
const MAX_TURN_EVENT_VALUES = 8
const MAX_TURN_EVENT_VALUE_KEY_CHARS = 32
const MAX_TURN_EVENT_VALUE_CHARS = 64
const MAX_STEER_TEXT_CHARS = 2_000
const MAX_NAME_CHARS = 200
const ACTION_TEXTS = [['query', 160], ['target', 300], ['operation', 100], ['title', 300], ['documentId', 128], ['connectorTool', 200], ['pages', 40], ['shelf', 40]] as const
const MAX_CALL_ID_CHARS = 64
const MAX_SUBAGENT_RUN_ID_CHARS = 64
const MAX_TODOS = 30
const MAX_TODO_CHARS = 200
const MAX_DETAIL_ENTRIES = 16
const MAX_DETAIL_VALUE_CHARS = 200
const MAX_SUBAGENT_BRIEF_CHARS = 2000
const MAX_SUBAGENT_REPORT_CHARS = 6000
const MAX_DETAIL_LIST_ITEMS = 8

const CONFIDENCES = ['low', 'medium', 'high'] as const
export const CAPPED_REASONS = [
  'ungrounded',
  'quote_unverified',
  'law_unsettled',
  'open_point',
  'normative_claim_uncited',
  'measurement_only',
  'citation_fallback',
] as const
const ROUTING_DECISIONS = ['meta', 'shallow', 'deep', 'error'] as const
export const TRUNCATION_REASONS = [
  'wall_clock',
  'step_limit',
  'upstream_timeout',
  'user_requested',
] as const
export const ANSWER_DEGRADED_REASONS = [
  'no_report_file',
  'no_valid_citations',
  'cards_generation_failed',
  'basis_unread',
] as const

const stringList = (value: unknown, maxItems: number, maxChars: number): string[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const items = value
    .slice(0, maxItems)
    .map((item) => cappedText(item, maxChars))
    .filter((item): item is string => item !== undefined)
  return items.length > 0 ? items : undefined
}

const alignedDetailList = (value: unknown): string[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const items = value.slice(0, MAX_DETAIL_LIST_ITEMS).map((item) => cappedText(item, MAX_DETAIL_VALUE_CHARS) ?? '')
  return items.some(Boolean) ? items : undefined
}

const isStepKind = (value: unknown): value is StepKind =>
  typeof value === 'string' && (STEP_KINDS as readonly string[]).includes(value)

const nonNegativeInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined

function sanitizeDetail(input: unknown): Record<string, StepDetailValue> | undefined {
  if (!isRecord(input)) return undefined
  const detail: Record<string, StepDetailValue> = {}
  for (const [name, value] of Object.entries(input).slice(0, MAX_DETAIL_ENTRIES)) {
    const safeName = cappedText(name, MAX_TURN_EVENT_VALUE_KEY_CHARS)
    if (!safeName) continue
    if (typeof value === 'boolean') detail[safeName] = value
    else if (typeof value === 'number' && Number.isFinite(value)) detail[safeName] = value
    else if (typeof value === 'string') detail[safeName] = value.slice(0, MAX_DETAIL_VALUE_CHARS)
    else {
      const list = alignedDetailList(value)
      if (list) detail[safeName] = list
    }
  }
  return Object.keys(detail).length > 0 ? detail : undefined
}

const ACTION_COUNT_KEYS = ['hits', 'documents', 'searched', 'files', 'folders', 'items'] as const

function sanitizeActionCounts(input: unknown): StoredActionCounts | undefined {
  if (!isRecord(input)) return undefined
  const counts: StoredActionCounts = {}
  for (const key of ACTION_COUNT_KEYS) {
    const value = nonNegativeInt(input[key])
    if (value !== undefined) counts[key] = value
  }
  return Object.keys(counts).length > 0 ? counts : undefined
}

const LEGACY_PLACE_ROOTS: ReadonlyArray<readonly [string, ActionMount]> = [
  ['/project/', 'project'],
  ['/office/', 'office'],
  ['/personal/', 'personal'],
  ['/chat/', 'chat'],
  ['/law/oib/', 'law'],
  ['/law/', 'law'],
]

const placeOfPath = (path: string): Pick<StoredAction, 'mount' | 'target'> | null => {
  if (path === '/') return { mount: 'estate' }
  const root = LEGACY_PLACE_ROOTS.find(([prefix]) => `${path}/`.startsWith(prefix))
  if (!root) return null
  const [prefix, mount] = root
  const folder = mount === 'law' ? '' : `${path}/`.slice(prefix.length).replace(/\/+$/, '')
  return { mount, ...(folder ? { target: folder } : {}) }
}

export function legacyPlace(
  action: StoredAction
): Partial<Pick<StoredAction, 'verb' | 'mount' | 'target' | 'query'>> | null {
  if (action.mount) return null
  const target = action.target?.trim() ?? ''
  if (!target.startsWith('/')) return null
  if (action.verb === 'read') {
    const slash = target.lastIndexOf('/')
    const leaf = target.slice(slash + 1)
    if (/^readme\.md$/i.test(leaf)) {
      const folder = placeOfPath(target.slice(0, slash) || '/')
      return folder ? { verb: 'list', ...folder } : null
    }
    return leaf ? { target: leaf.replace(/(\.[a-z0-9]{1,5})\.md$/i, '$1') } : null
  }
  if (action.verb !== 'list' && action.verb !== 'search') return null
  const [path, pattern] = target.split(' · ', 2)
  const query = action.query ?? (pattern?.trim() || undefined)
  const place = placeOfPath(path)
  return place ? { ...place, ...(query ? { query } : {}) } : null
}

function sanitizeAction(input: unknown): StoredAction | null {
  if (!isRecord(input)) return null
  const verb = oneOf(input.verb, ACTION_VERBS)
  if (!verb) return null
  const action: StoredAction = { verb, status: oneOf(input.status, ACTION_STATUSES) ?? 'ok' }
  for (const [key, limit] of ACTION_TEXTS) {
    const text = cappedText(input[key], limit)
    if (text) action[key] = text
  }
  const connectorId = cappedText(input.connectorId, 128)
  if (connectorId && isUuid(connectorId)) action.connectorId = connectorId
  const mode = oneOf(input.mode, ACTION_MODES)
  if (mode) action.mode = mode
  const mount = oneOf(input.mount, ACTION_MOUNTS)
  if (mount) action.mount = mount
  if (input.incomplete === true) action.incomplete = true
  if (input.missing === true && action.status === 'empty') action.missing = true
  if (input.proposed === true && action.status === 'ok') action.proposed = true
  const failure = action.status === 'error' ? oneOf(input.failure, ACTION_FAILURES) : undefined
  if (failure) action.failure = failure
  const openModel = failure === 'other_model' ? sanitizeOpenModel(input.openModel) : undefined
  if (openModel) action.openModel = openModel
  const counts = sanitizeActionCounts(input.counts)
  if (counts) action.counts = counts
  const measure = verb === 'measure' ? sanitizeMeasure(input.measure) : undefined
  if (measure) action.measure = measure
  const elapsedMs = nonNegativeInt(input.elapsedMs)
  if (elapsedMs !== undefined) action.elapsedMs = elapsedMs
  const legacy = legacyPlace(action)
  if (!legacy) return action
  const placed: StoredAction = { ...action, ...legacy }
  if (!legacy.target) delete placed.target
  return placed
}

const sanitizeTodo = (input: unknown): StoredTodo[] => {
  if (!isRecord(input)) return []
  const text = cappedText(input.text, MAX_TODO_CHARS)
  const status = oneOf(input.status, TODO_STATUSES)
  return text && status ? [{ text, status }] : []
}

const isTraceLane = (value: unknown): value is TraceLaneCard =>
  isRecord(value) &&
  typeof value.key === 'string' &&
  typeof value.label === 'string' &&
  typeof value.signal === 'string' &&
  typeof value.hitCount === 'number' &&
  Array.isArray(value.sources)

function sanitizeSubagent(input: unknown): StoredSubagent | undefined {
  if (!isRecord(input)) return undefined
  const brief = cappedText(input.brief, MAX_SUBAGENT_BRIEF_CHARS)
  const report = cappedText(input.report, MAX_SUBAGENT_REPORT_CHARS)
  return brief || report ? { ...(brief && { brief }), ...(report && { report }) } : undefined
}

function sanitizeStep(input: unknown): StoredThinkingStep | null {
  if (!isRecord(input) || !isStepKind(input.kind)) return null
  const id = cappedText(input.id, 128)
  const userMessageId = cappedText(input.userMessageId, 128)
  if (!id || !userMessageId) return null

  const step: StoredThinkingStep = {
    id,
    userMessageId,
    timestamp:
      cappedText(input.timestamp, 40) ??
      (input.timestamp instanceof Date ? input.timestamp.toISOString() : ''),
    isComplete: input.isComplete === true,
    kind: input.kind,
  }
  if (input.scope === 'deep') step.scope = 'deep'
  const { turnEvent } = sanitizeTurnEvent(input.turnEvent, input.slot === STEER_SLOT ? MAX_STEER_TEXT_CHARS : MAX_TURN_EVENT_VALUE_CHARS)
  if (turnEvent) step.turnEvent = turnEvent
  const traceLanes = Array.isArray(input.traceLanes)
    ? input.traceLanes
        .slice(0, MAX_TRACE_LANES)
        .filter(isTraceLane)
        .map((lane) => ({
          ...lane,
          key: modernizeLane(lane.key) ?? lane.key,
          ...(lane.kind ? { kind: lane.kind as SourceKind } : {}),
        }))
    : []
  if (traceLanes.length > 0) step.traceLanes = traceLanes
  const round = nonNegativeInt(input.round)
  if (round !== undefined) step.round = round
  const tool = cappedText(input.tool, MAX_NAME_CHARS)
  if (tool) step.tool = tool
  const skill = cappedText(input.skill, MAX_SKILL_CHARS)
  if (skill) step.skill = skill
  const slot = cappedText(input.slot, MAX_TURN_EVENT_KEY_CHARS)
  if (slot) step.slot = slot
  const detail = sanitizeDetail(input.detail)
  if (detail) step.detail = detail
  const action = input.kind === 'action' ? sanitizeAction(input.action) : null
  if (action) step.action = action
  if (input.kind === 'todos' && Array.isArray(input.todos)) {
    step.todos = input.todos.slice(0, MAX_TODOS).flatMap(sanitizeTodo)
  }
  const callId =
    input.kind === 'action' || input.kind === 'sources' ? cappedText(input.callId, MAX_CALL_ID_CHARS) : undefined
  if (callId) step.callId = callId
  const subagentRunId = cappedText(input.subagentRunId, MAX_SUBAGENT_RUN_ID_CHARS)
  if (subagentRunId) step.subagentRunId = subagentRunId
  const subagent = sanitizeSubagent(input.subagent)
  if (subagent) step.subagent = subagent
  return step
}

export function sanitizeThinkingSteps(input: unknown): StoredThinkingStep[] | undefined {
  if (!Array.isArray(input)) return undefined
  const steps = boundSteps(
    input
      .slice(0, MAX_THINKING_STEPS_READ)
      .map(sanitizeStep)
      .filter((step): step is StoredThinkingStep => step !== null)
  )
  return steps.length > 0 ? steps : undefined
}

export function boundSteps(steps: readonly StoredThinkingStep[]): StoredThinkingStep[] {
  let excess = steps.length - MAX_THINKING_STEPS
  if (excess <= 0) return [...steps]
  const dropped = new Set<number>()
  const tiers = [...new Set(Object.values(DROP_ORDER))].sort((a, b) => a - b)
  for (const tier of tiers) {
    for (let index = 0; index < steps.length && excess > 0; index += 1) {
      if (dropTier(steps[index]) !== tier) continue
      dropped.add(index)
      excess -= 1
    }
  }
  return steps.filter((_, index) => !dropped.has(index))
}

function sanitizeTurnEvent(input: unknown, maxValueChars: number): { turnEvent?: StoredThinkingStep['turnEvent'] } {
  if (!isRecord(input)) return {}
  const stored = cappedText(input.key, MAX_TURN_EVENT_KEY_CHARS)
  if (!stored) return {}
  const key = modernizeTurnEventKey(stored)
  const values: Record<string, string> = {}
  if (isRecord(input.values)) {
    for (const [name, value] of Object.entries(input.values).slice(0, MAX_TURN_EVENT_VALUES)) {
      const safeName = cappedText(modernizeTurnEventValueName(key, name), MAX_TURN_EVENT_VALUE_KEY_CHARS)
      const safeValue = cappedText(value, maxValueChars)
      if (safeName && safeValue !== undefined) values[safeName] = safeValue
    }
  }
  const reason = cappedText(input.reason, MAX_REASON_CHARS)
  const event: NonNullable<StoredThinkingStep['turnEvent']> = { key }
  if (Object.keys(values).length > 0) event.values = values
  if (reason) event.reason = reason
  if (Array.isArray(input.tools)) {
    const tools = input.tools
      .slice(0, MAX_TURN_EVENT_VALUES)
      .map((name) => cappedText(name, MAX_TURN_EVENT_VALUE_CHARS))
      .filter((name): name is string => Boolean(name))
    if (tools.length > 0) event.tools = tools
  }
  return { turnEvent: event }
}

export function sanitizeProvenance(input: unknown): MessageProvenance | null {
  if (!isRecord(input)) return null
  const out: MessageProvenance = {}

  const steps = sanitizeThinkingSteps(input.thinkingSteps)
  if (steps) out.thinkingSteps = steps

  const confidence = oneOf(input.answerConfidence, CONFIDENCES)
  if (confidence) out.answerConfidence = confidence

  const cappedReason = oneOf(input.answerConfidenceCappedReason, CAPPED_REASONS)
  if (cappedReason) out.answerConfidenceCappedReason = cappedReason

  const confidenceReason = cappedText(input.answerConfidenceReason, MAX_REASON_CHARS)
  if (confidenceReason) out.answerConfidenceReason = confidenceReason

  const routing = oneOf(input.routingDecision, ROUTING_DECISIONS)
  if (routing) out.routingDecision = routing

  const escalationReason = cappedText(input.escalationReason, MAX_REASON_CHARS)
  if (escalationReason) out.escalationReason = escalationReason

  if (
    typeof input.answerDurationMs === 'number' &&
    Number.isFinite(input.answerDurationMs) &&
    input.answerDurationMs > 0 &&
    input.answerDurationMs <= MAX_ANSWER_DURATION_MS
  ) {
    out.answerDurationMs = Math.round(input.answerDurationMs)
  }

  if (isChatEffort(input.reasoningEffort)) out.reasoningEffort = input.reasoningEffort

  const skillsActivated = stringList(input.skillsActivated, MAX_SKILLS, MAX_SKILL_CHARS)
  if (skillsActivated) out.skillsActivated = skillsActivated
  const skillsHidden = stringList(input.skillsHidden, MAX_SKILLS, MAX_SKILL_CHARS)
  if (skillsHidden) out.skillsHidden = skillsHidden

  if (isRecord(input.citationsRemoved) && typeof input.citationsRemoved.count === 'number') {
    const reasons = Array.isArray(input.citationsRemoved.reasons)
      ? input.citationsRemoved.reasons
          .slice(0, MAX_REMOVED_REASONS)
          .map((reason) => cappedText(reason, MAX_REMOVED_REASON_CHARS))
          .filter((reason): reason is string => reason !== undefined)
      : []
    out.citationsRemoved = {
      count: Math.max(0, Math.trunc(input.citationsRemoved.count)),
      reasons,
    }
  }

  const filesNotRead = sanitizeFilesNotRead(input.filesNotRead)
  if (filesNotRead) out.filesNotRead = filesNotRead

  if (input.researchTruncated === true) out.researchTruncated = true
  if (input.stopped === true) out.stopped = true
  if (input.interrupted === true) out.interrupted = true

  const truncationReason = oneOf(input.truncationReason, TRUNCATION_REASONS)
  if (truncationReason) out.truncationReason = truncationReason

  if (Array.isArray(input.degradedReasons)) {
    const reasons = [
      ...new Set(
        input.degradedReasons
          .map((reason) => oneOf(reason, ANSWER_DEGRADED_REASONS))
          .filter((reason): reason is AnswerDegradedReason => reason !== undefined)
      ),
    ]
    if (reasons.length > 0) out.degradedReasons = reasons
  }

  const jobId = cappedText(input.deepResearchJobId, 128)
  if (jobId) out.deepResearchJobId = jobId

  const ledger = sanitizeRetrievalLedger(input.retrievalLedger)
  if (ledger) out.retrievalLedger = ledger

  const stamps = sanitizeQuoteStamps(input.quoteStamps)
  if (stamps) out.quoteStamps = stamps

  const check = sanitizeConfidenceCheck(input.confidenceCheck)
  if (check) out.confidenceCheck = check
  if (input.answerConfidenceVersion === 1 || input.answerConfidenceVersion === 2) {
    out.answerConfidenceVersion = input.answerConfidenceVersion
  }
  if (input.confidencePending === true) out.confidencePending = true
  if (input.lookupFoundNothing === true) out.lookupFoundNothing = true
  if (input.restsOnRecords === true) out.restsOnRecords = true

  return Object.keys(out).length > 0 ? out : null
}
