import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { askAgent, getAsk } from '@/lib/agent-asks/service'
import { isTerminalAskState, type AskView } from '@/lib/agent-asks/ask-wire'
import type { AuthorizedSession, UserSession } from '@/lib/auth/types'
import { isAgentAskEnabled } from '@/lib/authz/feature-flags'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { getPlatformOrganizationId } from '@/lib/authz/platform'
import { findMessageInConversation } from '@/lib/conversations/repository'
import { withTenant } from '@/lib/db/tenant-context'
import { isUuid } from '@/lib/ids'
import { isTraceId } from '@/lib/langfuse/config'
import { goldenDatasetRunName, recordGoldenScores } from '@/lib/langfuse/golden-run-score'
import { listProjectsInOrg } from '@/lib/projects/repository'
import { knowledgeContextForStatedSite } from '../context/service'
import { COVERAGE_LEVELS } from '../wire/vocab'
import { readOrganizationCountries } from '../platform/entitlements'
import { goldenFocus } from './focus'
import { requirePlatform } from '../platform/service-gate'
import { GOLDEN_MEASURES } from '../wire/golden-case'
import type { GoldenAnswer, GoldenCase, GoldenCaseResult, GoldenRunCaseView, GoldenRunView, GoldenTurnResult, GoldenUnmeasured } from '../wire/golden-case'
import {
  answerLedger,
  changeRequestGoldenCases,
  claimCaseForAsking,
  findGoldenRun,
  finishGoldenRun,
  insertGoldenRun,
  ledgerCostUsd,
  releasedGoldenCases,
  settleCase,
  settleTurn,
  stableReleaseSeq,
  type AnswerLedger,
  type GoldenRunState,
  type StoredGoldenCase,
} from './repository'
import { scoreGoldenCase, scoreGoldenConversation, scoreGoldenTurn, turnsOf } from './score'

export const CONCURRENT_CASES = 4

const isAuthorized = (session: UserSession): session is AuthorizedSession => typeof session.organizationId === 'string' && session.organizationId.length > 0

async function requireOperator(session: UserSession | null): Promise<AuthorizedSession> {
  const operator = await requirePlatform(session, PLATFORM_PERMISSIONS.knowledgeWrite)
  if (!isAuthorized(operator) || operator.organizationId !== (await getPlatformOrganizationId())) {
    throw new ForbiddenError('A golden run asks in the platform organization; make it your active organization and run again.')
  }
  return operator
}

async function casesFor(body: { countryId: string; changeRequestId?: string }): Promise<StoredGoldenCase[]> {
  if (!body.changeRequestId) return releasedGoldenCases(body.countryId)
  const request = await changeRequestGoldenCases(body.changeRequestId)
  if (!request) throw new NotFoundError('No change request with this id; list them first.')
  if (request.countryId !== body.countryId) throw new ConflictError(`That change request is for ${request.countryId}, not ${body.countryId}.`, { reason: 'golden-run-country-mismatch' })
  if (!request.inPreview) throw new ConflictError('Publish the change request to preview first; its golden cases run from there.', { reason: 'golden-run-not-in-preview' })
  return request.cases
}

export async function startGoldenRun(session: UserSession | null, body: { countryId: string; changeRequestId?: string; caseKeys?: string[] }): Promise<GoldenRunView> {
  const operator = await requireOperator(session)
  if (!isAgentAskEnabled(operator)) {
    throw new ConflictError('A golden run asks through the ask door, which is off for your organization (the agent-requests feature flag). Switch it on for the platform organization, then run again.', {
      reason: 'golden-run-ask-off',
    })
  }
  const countries = await readOrganizationCountries(operator.organizationId)
  if (!countries.entitled.some((entry) => entry.countryId === body.countryId)) {
    throw new ConflictError(`Your organization is not entitled to ${body.countryId}, so its turns read none of that law. Entitle it with platform-org-country-entitle, then run again.`, {
      reason: 'golden-run-not-entitled',
    })
  }
  const every = await casesFor(body)
  const wanted = body.caseKeys ? new Set(body.caseKeys) : null
  const cases = wanted ? every.filter((stored) => wanted.has(stored.golden.key)) : every
  const missing = wanted ? [...wanted].filter((key) => !every.some((stored) => stored.golden.key === key)) : []
  if (missing.length > 0) throw new NotFoundError(`No golden case ${missing.join(', ')} for ${body.countryId}.`)
  if (cases.length === 0) {
    throw new ConflictError(`${body.countryId} has no golden cases ${body.changeRequestId ? 'in that change request' : 'released'}; propose them as golden_case records first.`, {
      reason: 'golden-run-no-cases',
    })
  }
  const runId = await insertGoldenRun({
    countryId: body.countryId,
    changeRequestId: body.changeRequestId ?? null,
    askedIn: operator.organizationId,
    startedBy: operator.userId,
    releaseSeq: await stableReleaseSeq(body.countryId),
    cases,
  })
  return advance(operator, runId, 0)
}

export async function advanceGoldenRun(session: UserSession | null, runId: string, waitSeconds: number): Promise<GoldenRunView> {
  return advance(await requireOperator(session), runId, waitSeconds)
}

async function requireRun(runId: string): Promise<GoldenRunState> {
  const state = isUuid(runId) ? await findGoldenRun(runId) : null
  if (!state) throw new NotFoundError('No golden run with this id.')
  return state
}

export async function getGoldenRun(session: UserSession | null, runId: string): Promise<GoldenRunView> {
  await requirePlatform(session, PLATFORM_PERMISSIONS.settingsView)
  return viewOf(await requireRun(runId))
}

async function advance(operator: AuthorizedSession, runId: string, waitSeconds: number): Promise<GoldenRunView> {
  const state = await requireRun(runId)
  if (state.run.startedBy !== operator.userId || state.run.askedIn !== operator.organizationId) {
    throw new ForbiddenError('Only the person who started a golden run steps it: its questions are asked as them. Read it with platform-knowledge-golden-run-get.')
  }
  const asked = state.cases.filter(isRunning)
  await Promise.all(asked.map((entry, index) => settle(operator, state, entry, index === 0 ? waitSeconds : 0)))
  const after = (await findGoldenRun(runId)) ?? state
  const running = after.cases.filter(isRunning).length
  const next = nextToAsk(after.cases, Math.max(0, CONCURRENT_CASES - running))
  await Promise.all(next.map((entry) => ask(operator, after, entry)))
  const final = (await findGoldenRun(runId)) ?? after
  if (final.cases.every((entry) => entry.settledAt) && !final.run.finishedAt) {
    await finishGoldenRun(runId)
    return viewOf((await findGoldenRun(runId)) ?? final)
  }
  return viewOf(final)
}

type RunCase = GoldenRunState['cases'][number]
type RunProgress = Pick<RunCase, 'askId' | 'conversationId' | 'settledAt' | 'turns'>

const turnCount = (golden: GoldenCase): number => turnsOf(golden).length

const turnSettled = (entry: RunProgress): boolean => entry.askId !== null && entry.turns.at(-1)?.askId === entry.askId

export const isRunning = (entry: RunProgress): boolean => entry.askId !== null && !entry.settledAt && !turnSettled(entry)

export const isDue = (entry: RunProgress): boolean => !entry.settledAt && (entry.askId === null || turnSettled(entry))

export function nextToAsk<T extends RunProgress>(cases: readonly T[], room: number): T[] {
  const due = cases.filter(isDue)
  return [...due.filter((entry) => entry.conversationId !== null), ...due.filter((entry) => entry.conversationId === null)].slice(0, room)
}

const turnLabel = (golden: GoldenCase, index: number): string => (turnCount(golden) > 1 ? `turn ${index + 1} of ${turnCount(golden)}: ` : '')

async function projectNamed(organizationId: string, name: string): Promise<string> {
  const named = (await listProjectsInOrg(organizationId)).filter((project) => project.name === name)
  if (named.length === 1 && named[0]) return named[0].id
  throw new Error(
    named.length === 0
      ? `no project named "${name}" in the organization the run asks in; create it there with the files the case names`
      : `${named.length} projects are named "${name}" in the organization the run asks in; keep one`,
  )
}

async function ask(operator: AuthorizedSession, state: GoldenRunState, entry: RunCase): Promise<void> {
  const scope = { organizationId: operator.organizationId, userId: operator.userId }
  const index = entry.turns.length
  const turn = turnsOf(entry.golden)[index]
  const label = turnLabel(entry.golden, index)
  let lost = false
  const beforeTurn = async (started: { id: string; conversationId: string }) => {
    lost = !(await claimCaseForAsking(state.run.id, entry.recordId, { askId: started.id, conversationId: started.conversationId, afterAskId: entry.askId }))
    if (lost) throw new Error('the case was asked by another step of this run')
  }
  try {
    if (!turn) throw new Error(`the case has no turn ${index + 1}`)
    const projectName = entry.golden.context.projectName ?? null
    const continued = index > 0 && entry.conversationId ? { conversationId: entry.conversationId } : null
    const projectId = !continued && projectName ? await projectNamed(operator.organizationId, projectName) : null
    const thread = continued ?? (projectId ? { projectId } : {})
    const focus = continued ? undefined : await withTenant(scope, () => goldenFocus(operator, projectId, entry.golden.context.focus))
    const asked = { question: turn.question, waitSeconds: 0, ...thread, ...(focus && { focus }) }
    const view = await withTenant(scope, () => askAgent(operator, asked, { beforeTurn }))
    if (!lost && view.state !== 'completed' && isTerminalAskState(view.state)) {
      await settleCase(state.run.id, entry.recordId, { failure: `${label}${view.state}: ${view.reason ?? 'no reason given'}` })
    }
  } catch (error) {
    if (!lost) await settleCase(state.run.id, entry.recordId, { failure: `${label}not asked: ${error instanceof Error ? error.message : String(error)}` })
  }
}

async function recordsReleasedAt(organizationId: string, golden: GoldenCase, countryId: string): Promise<boolean> {
  const context = await knowledgeContextForStatedSite(organizationId, { territoryId: golden.context.territoryId ?? countryId, filedOn: null })
  return (COVERAGE_LEVELS as readonly string[]).includes(context.gate.state) && context.gate.state !== 'none'
}

export function goldenAnswerOf(view: AskView, recordsReleased: boolean): GoldenAnswer {
  const confidence = view.answer?.confidence
  return {
    text: view.answer?.text ?? '',
    confidence: confidence ? { level: confidence.level, ...(confidence.reason ? { reason: confidence.reason } : {}) } : null,
    sources: (view.answer?.sources ?? []).map((source) => ({
      name: source.name,
      kind: source.kind,
      documentId: source.documentId,
      ...(source.documentId.startsWith('url:') ? { url: source.url } : {}),
      ...(source.clause ? { clause: source.clause } : {}),
    })),
    recordsReleased,
  }
}

async function traceIdOf(operator: AuthorizedSession, view: AskView): Promise<string | null> {
  const messageId = view.answer?.messageId
  if (!messageId) return null
  const message = await withTenant({ organizationId: operator.organizationId, userId: operator.userId }, () => findMessageInConversation(view.conversationId, messageId))
  const traceId = (message?.metadata as { trace_id?: unknown } | null)?.trace_id
  return isTraceId(traceId) ? traceId : null
}

async function settle(operator: AuthorizedSession, state: GoldenRunState, entry: RunCase, waitSeconds: number): Promise<void> {
  if (!entry.askId || turnSettled(entry)) return
  const index = entry.turns.length
  const label = turnLabel(entry.golden, index)
  let view: AskView
  try {
    view = await withTenant({ organizationId: operator.organizationId, userId: operator.userId }, () => getAsk(operator, entry.askId as string, waitSeconds))
  } catch (error) {
    await settleCase(state.run.id, entry.recordId, { failure: `${label}the ask could not be read: ${error instanceof Error ? error.message : String(error)}` })
    return
  }
  if (!isTerminalAskState(view.state) || view.answer?.confidencePending) return
  if (view.state !== 'completed' || !view.answer) {
    await settleCase(state.run.id, entry.recordId, { failure: `${label}${view.state}: ${view.reason ?? 'no answer'}` })
    return
  }
  const [recordsReleased, costs, traceId, ledgerOfAnswer] = await Promise.all([
    recordsReleasedAt(operator.organizationId, entry.golden, state.run.countryId),
    ledgerCostUsd(operator.organizationId, [view.conversationId]),
    traceIdOf(operator, view),
    answerLedger(operator.organizationId, view.conversationId, view.answer.messageId),
  ])
  const usage = turnUsage(ledgerOfAnswer)
  const answer = goldenAnswerOf(view, recordsReleased)
  const seconds = view.endedAt ? Math.round((Date.parse(view.endedAt) - Date.parse(view.createdAt)) / 100) / 10 : null
  const ledger = costs.get(view.conversationId) ?? null
  const confidence = view.answer.confidence?.level ?? null
  if (turnCount(entry.golden) === 1) {
    const scored = scoreGoldenCase(entry.golden, answer)
    const result: GoldenCaseResult = {
      checks: scored.checks,
      scores: { ...scored.scores, ...timed(seconds, ledger) },
      unconfirmed: scored.unconfirmed,
      unverified: scored.unverified,
      confidence,
      seconds,
      costUsd: ledger,
      traceId,
      ...usage,
    }
    await settleCase(state.run.id, entry.recordId, { passed: scored.passed, result })
    await recordGoldenScores({ runId: state.run.id, countryId: state.run.countryId, golden: entry.golden, result })
    return
  }
  const scored = scoreGoldenTurn(entry.golden, index, answer)
  const costUsd = turnCost(ledger, entry.turns)
  const turn: GoldenTurnResult = {
    turn: index + 1,
    askId: entry.askId,
    passed: scored.passed,
    checks: scored.checks,
    scores: { ...scored.scores, ...timed(seconds, costUsd) },
    unconfirmed: scored.unconfirmed,
    unverified: scored.unverified,
    confidence,
    seconds,
    costUsd,
    traceId,
    ...usage,
  }
  if (index + 1 < turnCount(entry.golden)) {
    await settleTurn(state.run.id, entry.recordId, turn)
    return
  }
  const result = conversationResult([...entry.turns, turn])
  if (await settleCase(state.run.id, entry.recordId, { passed: result.scores['golden-case-passed'] === true, result, turn })) {
    await recordGoldenScores({ runId: state.run.id, countryId: state.run.countryId, golden: entry.golden, result })
  }
}

const timed = (seconds: number | null, costUsd: number | null) => ({
  ...(seconds === null ? {} : { 'golden-seconds': seconds }),
  ...(costUsd === null ? {} : { 'golden-cost-usd': costUsd }),
})

const micro = (value: number) => Math.round(value * 1e6) / 1e6

export function turnCost(ledger: number | null, earlier: readonly Pick<GoldenTurnResult, 'costUsd'>[]): number | null {
  if (ledger === null) return null
  return Math.max(0, micro(ledger - earlier.reduce((sum, turn) => sum + (turn.costUsd ?? 0), 0)))
}

export const FIRST_WORD_UNRECORDED = 'the ask door starts the turn and reads only its end, so no first streamed text timestamp is recorded'

export const NO_LEDGER_CALLS = 'the usage ledger holds no model call for the answer message'

type Usage = Pick<GoldenTurnResult, 'rounds' | 'inputTokens' | 'secondsToFirstWord' | 'unmeasured'>

export function turnUsage(ledger: AnswerLedger | null): Usage {
  return {
    rounds: ledger?.agentRounds ?? null,
    inputTokens: ledger?.inputTokens ?? null,
    secondsToFirstWord: null,
    unmeasured: { secondsToFirstWord: FIRST_WORD_UNRECORDED, ...(ledger ? {} : { rounds: NO_LEDGER_CALLS, inputTokens: NO_LEDGER_CALLS }) },
  }
}

function conversationUsage(turns: readonly GoldenTurnResult[]): Usage {
  const sum = (pick: (turn: GoldenTurnResult) => number | null | undefined) => total(turns.map((turn) => pick(turn) ?? null), (value) => value)
  const unmeasured: GoldenUnmeasured = {}
  for (const measure of GOLDEN_MEASURES) {
    const known = turns.some((turn) => turn[measure] !== null && turn[measure] !== undefined)
    const reason = turns.find((turn) => turn.unmeasured?.[measure])?.unmeasured?.[measure]
    if (!known) unmeasured[measure] = reason ?? 'no turn recorded it'
  }
  return {
    rounds: sum((turn) => turn.rounds),
    inputTokens: sum((turn) => turn.inputTokens),
    secondsToFirstWord: turns[0]?.secondsToFirstWord ?? null,
    unmeasured,
  }
}

const total = (values: readonly (number | null)[], round: (value: number) => number): number | null => {
  const known = values.filter((value): value is number => value !== null)
  return known.length === 0 ? null : round(known.reduce((sum, value) => sum + value, 0))
}

export function conversationResult(turns: readonly GoldenTurnResult[]): GoldenCaseResult {
  const whole = scoreGoldenConversation(turns)
  const last = turns.at(-1)
  const seconds = total(
    turns.map((turn) => turn.seconds),
    (value) => Math.round(value * 10) / 10,
  )
  const costUsd = total(
    turns.map((turn) => turn.costUsd),
    micro,
  )
  return {
    checks: whole.checks,
    scores: { ...whole.scores, ...timed(seconds, costUsd) },
    unconfirmed: whole.unconfirmed,
    unverified: whole.unverified,
    confidence: last?.confidence ?? null,
    seconds,
    costUsd,
    traceId: last?.traceId ?? null,
    ...conversationUsage(turns),
    turns: [...turns],
  }
}

const median = (values: number[]): number | null => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
}

function caseView(entry: RunCase): GoldenRunCaseView {
  return {
    key: entry.golden.key,
    recordId: entry.recordId,
    question: entry.golden.question,
    turnCount: turnCount(entry.golden),
    turns: entry.turns,
    state: entry.settledAt ? 'settled' : entry.askId ? 'asked' : 'pending',
    passed: entry.passed,
    failure: entry.failure,
    askId: entry.askId,
    result: entry.result,
  }
}

export function viewOf(state: GoldenRunState): GoldenRunView {
  const cases = state.cases.map(caseView)
  const settled = cases.filter((entry) => entry.state === 'settled')
  const results = settled.flatMap((entry) => (entry.result ? [entry.result] : []))
  const numbers = (pick: (result: GoldenCaseResult) => number | null) => results.flatMap((result) => (pick(result) === null ? [] : [pick(result) as number]))
  return {
    runId: state.run.id,
    countryId: state.run.countryId,
    changeRequestId: state.run.changeRequestId,
    releaseSeq: state.run.releaseSeq,
    startedAt: state.run.startedAt.toISOString(),
    finishedAt: state.run.finishedAt?.toISOString() ?? null,
    summary: {
      cases: cases.length,
      pending: cases.filter((entry) => entry.state === 'pending').length,
      asked: cases.filter((entry) => entry.state === 'asked').length,
      settled: settled.length,
      passed: settled.filter((entry) => entry.passed === true).length,
      failed: settled.filter((entry) => entry.passed === false && !entry.result?.unverified).length,
      unverified: settled.filter((entry) => entry.result?.unverified === true).length,
      unanswered: settled.filter((entry) => entry.failure !== null).length,
      unconfirmed: results.reduce((sum, result) => sum + result.unconfirmed, 0),
    },
    medianSeconds: median(numbers((result) => result.seconds)),
    medianCostUsd: median(numbers((result) => result.costUsd)),
    datasetRun: goldenDatasetRunName(state.run.id),
    cases,
  }
}
