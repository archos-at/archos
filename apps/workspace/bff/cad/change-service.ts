import 'server-only'
import { refuseElsewhere, requireOwnCard, requirePersonDecision } from '@/lib/agent-api/person-decision'
import { actingDecision, actingTurn } from '@/lib/agent-api/acting-session'
import { ApiError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort, bestEffortInBackground } from '@/lib/best-effort'
import type { CadChange } from '@/lib/db/schema/cad'
import { withdrawOperationProposals } from '@/lib/proposals/service'
import { ask, awaitCall, modelOf, personOf, place } from './ask'
import { withdrawQueuedCall } from './call-repository'
import { cautionOf, type CadCaution } from './caution-wire'
import { changeInWords } from './change-in-words'
import { isEachNamedOnce } from './names-in-model'
import { noteChangeStep } from './change-journey'
import {
  closePreview,
  dropUnsent,
  findChange,
  findChanges,
  findOpenChange,
  insertChange,
  latestReverts,
  saveOutcome,
  settleUnsent,
  standsAsRevert,
  takenOutOfEachChange,
} from './change-repository'
import { conflictsOf, differenceOf, guidKey, guidSet, isTiedTogether, isTouched, namesOf, withoutElements } from './change-selection'
import { countedIn, countedTitle, rowsWritten, titleOf } from './change-title'
import { editedSince, elementsToRemember, inverseOf, isOnUndoList, revertTitle, stepsNow, undoStepsFor, type ElementStates, type Inverse } from './change-undo'
import { requireCadProject } from './connection-service'
import { listLiveModels, type LiveModel } from './device-repository'
import {
  callFailure,
  alreadyDecided,
  cautionNamesOthers,
  changeDismissed,
  changeRefused,
  changeSuperseded,
  changeUnknown,
  changeWithdrawn,
  editedMeanwhile,
  noAnswer,
  notAsBefore,
  notInPreview,
  notLastStep,
  notRevertible,
  notWrittenByChange,
  nothingLeft,
  nothingToReplace,
  otherModelOpen,
  tiedTogether,
} from './errors'
import { noteCadStep, type CadJourney, type CadStep } from './journey'
import { tellPerson, type CadOwner } from './live'
import { elementSearch } from './older-connector'
import { whilePersonWaits } from './person-waits'
import { pictureOf } from './picture'
import { endEarlierHighlight } from './show-service'
import { releaseCalls } from './sweep'
import { cadUndoneSchema, type CadUndone } from './take-back-wire'
import { takenOutBefore, type CadTakenOutBefore } from './taken-out-before'
import { changeView } from './views'
import { withWholeNames } from './whole-names'
import { writtenOut } from './written-out'
import { cadRehearsalSchema, type CadApplyRequest, type CadCallError, type CadChangeInput, type CadChangeProposal, type CadChangeRow, type CadChangeView } from './wire'

export const APPLY_OPERATION = 'cad-change-apply'

const noted = <S extends CadStep>(owner: CadOwner, change: Pick<CadChange, 'projectKey'>, step: S, properties: CadJourney[S]): void =>
  bestEffortInBackground(`recording the step ${step}`, () => noteChangeStep(owner, change, step, properties))

const REHEARSE_MS = 90_000
const READ_MS = 45_000
const APPLY_MS = 180_000
const DECISION_WAIT_MS = 100_000
const LEAST_WAIT_MS = 10_000
const EXPLAIN_MS = 20_000
const ELEMENTS_PER_READ = 200
const MOST_ELEMENTS_REMEMBERED = 1_000

const timeLeft = (endsAt: number, most = Number.POSITIVE_INFINITY): number => Math.min(most, Math.max(LEAST_WAIT_MS, endsAt - Date.now()))

async function rehearse(owner: CadOwner, model: LiveModel, input: CadChangeInput, timeoutMs: number, signal?: AbortSignal) {
  const rehearsal = cadRehearsalSchema.safeParse(await ask(owner, model, { kind: 'rehearse', input, timeoutMs }, signal))
  if (!rehearsal.success) throw new UpstreamError('The CAD program sent a preview that could not be read.')
  const { plan, furtherPlans, composites, unlike, fields, carried, identities, valuesRead, outdatedZones = [], ...answer } = rehearsal.data
  return { ...answer, outdatedZones, picture: pictureOf({ plan, furtherPlans, composites, unlike, fields, carried, identities, valuesRead }) }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

async function readStates(owner: CadOwner, model: LiveModel, guids: readonly string[], timeoutMs: number, signal?: AbortSignal): Promise<ElementStates> {
  const states = new Map<string, Record<string, unknown>>()
  for (let start = 0; start < guids.length; start += ELEMENTS_PER_READ) {
    const asked = guids.slice(start, start + ELEMENTS_PER_READ)
    const params = { elements: asked.map((guid) => ({ elementId: { guid } })), fields: ['id', 'floorIndex', 'layerIndex', 'drawIndex', 'details'] }
    const input = { name: 'elements_get_details_of_elements', params, pageToken: null }
    const { answer } = await ask(owner, model, { kind: 'call', input, timeoutMs }, signal)
    const found: unknown[] = isRecord(answer) && Array.isArray(answer.detailsOfElements) ? answer.detailsOfElements : []
    if (found.length !== asked.length) throw new UpstreamError('The CAD program described other elements than it was asked about.')
    asked.forEach((guid, at) => {
      const state = found[at]
      if (isRecord(state)) states.set(guidKey(guid), state)
    })
  }
  return states
}

async function rememberFormer(owner: CadOwner, model: LiveModel, { steps }: CadChangeInput, signal?: AbortSignal): Promise<CadChangeInput['steps'] | null> {
  const guids = elementsToRemember(steps)
  if (!guids || guids.length > MOST_ELEMENTS_REMEMBERED) return null
  if (guids.length === 0) return []
  try {
    return undoStepsFor(steps, await readStates(owner, model, guids, READ_MS, signal))
  } catch (error) {
    if (error instanceof ApiError) return null
    throw error
  }
}

const tellChange = (owner: CadOwner, { id, projectId }: Pick<CadChange, 'id' | 'projectId'>) =>
  tellPerson(owner, { kind: 'cad.change', projectId, changeId: id })

const withdrawProposalsOf = (owner: CadOwner, changeIds: readonly string[]): Promise<void> =>
  withdrawOperationProposals(owner, { operation: APPLY_OPERATION, param: 'changeId', values: changeIds })

const WRITTEN: readonly CadChange['status'][] = ['applying', 'applied', 'unknown']

async function requireReplaceable(owner: CadOwner, projectId: string, replaces: readonly string[]): Promise<void> {
  const found = await findChanges(owner, projectId, replaces)
  const known = guidSet(found.map((change) => change.id))
  const missing = replaces.filter((id) => !known.has(guidKey(id)))
  if (missing.length > 0) throw nothingToReplace(missing)
}

function cautionsOnElementsToLeaveOut(cautions: readonly CadCaution[], changes: readonly CadChangeRow[]): CadCaution[] {
  const offered = guidSet(changes.flatMap((row) => (row.guid && row.action !== 'create' && !row.follows ? [row.guid] : [])))
  const others = cautions.flatMap(({ elements }) => elements.filter((guid) => !offered.has(guidKey(guid))))
  if (others.length > 0) throw cautionNamesOthers([...new Set(others)])
  return cautions.map(({ text, elements }) => ({ text, elements: [...new Set(elements.map(guidKey))] }))
}

export async function previewChange(
  session: AuthorizedSession,
  projectId: string,
  { projectKey, reason, cautions, replaces, title, steps, ...given }: CadChangeProposal & { projectKey?: string },
  signal?: AbortSignal
): Promise<CadChangeView & { missedWithoutValue?: string[]; takenOutBefore?: CadTakenOutBefore[] }> {
  await requireCadProject(session, projectId, 'project:edit')
  const owner = personOf(session)
  await requireReplaceable(owner, projectId, replaces)
  const model = await modelOf(owner, projectId, projectKey)
  const { readRows, missed, explained } = elementSearch((asked) => ask(owner, model, { kind: 'elements', input: asked, timeoutMs: READ_MS }, signal))
  const properties = await writtenOut(given, readRows).catch((error: unknown) => {
    throw explained(error)
  })
  const planned = { title, properties, steps }
  const { basis, changes, picture, rehearsed, unrehearsed, takeBack, stays, outdatedZones } = await rehearse(owner, model, planned, REHEARSE_MS, signal)
  const input = { ...planned, title: withWholeNames(title, changes) }
  const told = cautionsOnElementsToLeaveOut(cautions.map(cautionOf), changes)
  const recalled = async () => takenOutBefore(given, changes, await takenOutOfEachChange(owner, projectId, model.instance.projectKey))
  const before = (await bestEffort('recalling what the person took out of earlier changes', recalled)) ?? []
  const found = { ...missed(), ...(before.length > 0 ? { takenOutBefore: before } : {}) }
  const conversationId = actingTurn()?.conversationId ?? null
  const same = conversationId && replaces.length === 0 ? await findOpenChange(owner, projectId, conversationId, basis) : null
  const said = new Set(same?.cautions.map((one) => JSON.stringify(cautionOf(one))))
  if (same && told.every((one) => said.has(JSON.stringify(one)))) return { ...changeView(same), ...found }
  const { change, superseded } = await insertChange(owner, {
    projectId,
    projectKey: model.instance.projectKey,
    cadProjectName: model.instance.projectName,
    input,
    basis,
    changes,
    picture,
    rehearsed,
    unrehearsed,
    takeBack,
    stays: stays.map((one) => countedIn(one, changes)),
    outdatedZones,
    undoSteps: (rehearsed || unrehearsed.length > 0) && changes.length > 0 ? await rememberFormer(owner, model, input, signal) : null,
    reason: reason ?? null,
    cautions: told,
    leftOut: given.leftOut,
    conversationId,
  }, same ? [same.id] : replaces)
  await withdrawProposalsOf(owner, superseded)
  for (const id of [...superseded, change.id]) await tellChange(owner, { id, projectId })
  const at = { deviceId: model.instance.deviceId, instanceId: model.instance.id }
  const previewed = { rows: changes.length, rehearsed, take_back: takeBack, cautions: told.length, replaces: superseded.length }
  bestEffortInBackground('recording a previewed change', () => noteCadStep(owner, at, 'cad_change_previewed', previewed))
  return { ...changeView(change), ...found }
}

async function changeOf(owner: CadOwner, projectId: string, changeId: string): Promise<CadChange> {
  const change = await findChange(owner, projectId, changeId)
  if (!change) throw new NotFoundError('Change not found')
  return change
}

async function waitingFor(owner: CadOwner, projectKey: string): Promise<CadChangeView['waiting']> {
  const open = (await listLiveModels(owner, new Date())).filter(({ instance }) => instance.projectKey === projectKey)
  return open.length === 0 ? 'away' : (open.find(({ instance }) => instance.waiting)?.instance.waiting ?? null)
}

async function viewOf(owner: CadOwner, change: CadChange): Promise<CadChangeView> {
  const revert = (await latestReverts(owner, [change.id])).get(change.id)
  const writing = change.status === 'applying' || revert?.status === 'applying'
  return changeView(change, revert, writing ? await waitingFor(owner, change.projectKey) : null)
}

export async function getChange(session: AuthorizedSession, projectId: string, changeId: string): Promise<CadChangeView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  return viewOf(owner, await changeOf(owner, projectId, changeId))
}

async function modelOfChange(owner: CadOwner, change: CadChange): Promise<LiveModel> {
  const models = await listLiveModels(owner, new Date())
  const isOpen = models.some((model) => model.instance.projectKey === change.projectKey && model.linkedProjectId === change.projectId)
  if (!isOpen) {
    const others = models.filter((model) => model.instance.projectKey !== change.projectKey)
    throw otherModelOpen(change.cadProjectName, [...new Set(others.map((model) => model.instance.projectName))])
  }
  const madeIn = models.find(({ instance }) => instance.id === change.trail?.appliedIn && instance.projectKey === change.projectKey)
  if (madeIn) return madeIn
  return modelOf(owner, change.projectId, change.projectKey)
}

interface Writing {
  input: CadChangeInput
  basis: string
  leftOutRows: CadChangeRow[]
}

async function write(owner: CadOwner, model: LiveModel, change: CadChange, { input, basis, leftOutRows }: Writing, endsAt: number): Promise<void> {
  const revertOf = change.revertOf ?? undefined
  const announce = async () => {
    for (const id of [change.id, revertOf]) if (id) await tellChange(owner, { id, projectId: change.projectId })
  }
  const call = await place(owner, model, {
    kind: 'apply',
    input: { ...input, title: countedTitle(input.title, rowsWritten({ changes: change.changes, leftOutRows })), basis },
    purpose: { use: 'change', changeId: change.id, projectId: change.projectId, ...(revertOf ? { revertOf } : {}) },
    leftOutRows,
    timeoutMs: APPLY_MS,
  })
  if (call === 'change_taken') return
  await announce()
  const finished = await awaitCall(owner, call.id, timeLeft(endsAt))
  if (finished || !(await withdrawQueuedCall(owner, call.id))) return
  await announce()
  throw noAnswer()
}

const drifted = (names: string): CadCallError => ({
  code: 'drift',
  message: `The model changed since the preview${names ? `: ${names}` : ''}. Nothing was changed.`,
  changed: 'none',
})

/** Rows that say an element is modified and not which value: they cannot show that it changed since. */
const saysNoValue = (row: CadChangeRow): boolean => row.action === 'modify' && row.field === null
const reachesOutside = ({ unrehearsed }: CadChange): boolean => unrehearsed?.some(({ touches }) => touches?.length) === true

function rowsWithout(change: CadChange, without: readonly string[]): { guids: ReadonlySet<string>; leftOutRows: CadChangeRow[]; seen: CadChangeRow[] } {
  const guids = guidSet(without)
  const leftOutRows = change.changes.filter((row) => isTouched(row, guids))
  const previewed = guidSet(change.changes.flatMap((row) => row.guid ?? []))
  const strangers = [...guids].filter((guid) => !previewed.has(guid))
  if (strangers.length > 0) throw notInPreview(strangers)
  const seen = change.changes.filter((row) => !isTouched(row, guids))
  if (guids.size > 0 && seen.length === 0) throw nothingLeft()
  return { guids, leftOutRows, seen }
}

/** The rest of the change after the person took elements out, rehearsed anew. Null when the model changed since the preview. */
async function selectionOf(owner: CadOwner, model: LiveModel, change: CadChange, without: readonly string[], endsAt: number): Promise<Writing | null> {
  const { guids, leftOutRows, seen } = rowsWithout(change, without)
  const input = withoutElements(change.input, guids)
  if (input === 'inseparable') throw tiedTogether('', [])
  if (seen.some(saysNoValue) || reachesOutside(change)) {
    const whole = await rehearse(owner, model, change.input, timeLeft(endsAt, REHEARSE_MS))
    if (whole.basis !== change.basis) return refuseDrifted(owner, change, conflictsOf(differenceOf(change.changes, whole.changes)), leftOutRows)
  }
  const rest = await rehearse(owner, model, input, timeLeft(endsAt, REHEARSE_MS))
  const difference = differenceOf(seen, rest.changes)
  if (difference.gone.length + difference.fresh.length === 0) return { input, basis: rest.basis, leftOutRows }
  const conflicts = conflictsOf(difference)
  if (isTiedTogether(difference, input, guids)) throw tiedTogether(namesOf(conflicts), conflicts)
  return refuseDrifted(owner, change, conflicts, leftOutRows)
}

async function refuseDrifted(owner: CadOwner, change: CadChange, conflicts: ReturnType<typeof conflictsOf>, leftOutRows: CadChangeRow[]): Promise<null> {
  await settleUnsent(owner, change.id, { status: 'refused', outcome: { error: drifted(namesOf(conflicts)), conflicts }, leftOutRows })
  await tellChange(owner, change)
  noted(owner, change, 'cad_change_refused', { code: 'drift', changed: 'none', card_open: false })
  return null
}

/** The machine only says that something changed. Rehearsing once more says what; failing at it costs the names, nothing else. */
async function explainDrift(owner: CadOwner, model: LiveModel, change: CadChange, { input, leftOutRows }: Writing, endsAt: number): Promise<void> {
  const leftOut = guidSet(leftOutRows.flatMap((row) => row.guid ?? []))
  const seen = change.changes.filter((row) => !isTouched(row, leftOut))
  try {
    const now = await rehearse(owner, model, input, timeLeft(endsAt, EXPLAIN_MS))
    const conflicts = conflictsOf(differenceOf(seen, now.changes))
    if (conflicts.length === 0) return
    await saveOutcome(owner, change.id, { error: drifted(namesOf(conflicts)), conflicts })
    await tellChange(owner, change)
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
  }
}

function requireOpen(change: CadChange): void {
  if (change.supersededBy) throw changeSuperseded(change.supersededBy)
  if (change.dismissedAt) throw changeDismissed()
  if (change.withdrawnAt) throw changeWithdrawn()
}

async function seenPlainly(owner: CadOwner, model: LiveModel): Promise<void> {
  try {
    await endEarlierHighlight(owner, model)
  } catch (error) {
    console.warn('[CAD] An earlier highlight stays over the change:', error instanceof Error ? error.message : error)
  }
}

const ON_ITS_CARD = 'A change to the open model that a question cannot tell in full'

function inWords(change: CadChange, without: readonly string[]): string | null {
  const { seen, leftOutRows } = rowsWithout(change, without)
  return changeInWords(change, seen, leftOutRows)
}

export async function applyInWords(session: AuthorizedSession, projectId: string, changeId: string, without: readonly string[]): Promise<string> {
  await requireCadProject(session, projectId, 'project:edit')
  const owner = personOf(session)
  const change = await changeOf(owner, projectId, changeId)
  requireOpen(change)
  if (change.status === 'refused') throw changeRefused()
  if (change.status === 'unknown') throw changeUnknown()
  if (change.status !== 'previewed') throw alreadyDecided(titleOf(change))
  const told = inWords(change, without)
  if (told === null) return refuseElsewhere(ON_ITS_CARD)
  const model = await modelOfChange(owner, change)
  const areNamedOnce = await isEachNamedOnce(change.changes, (input) => ask(owner, model, { kind: 'elements', input, timeoutMs: READ_MS }))
  return areNamedOnce ? told : refuseElsewhere(ON_ITS_CARD)
}

function requireSeenInFull(change: CadChange, without: readonly string[]): void {
  if (actingDecision()?.decisionSource === 'elicitation' && inWords(change, without) !== null) return
  requireOwnCard(ON_ITS_CARD)
}

export async function applyChange(
  session: AuthorizedSession,
  projectId: string,
  changeId: string,
  { without }: CadApplyRequest = { without: [] }
): Promise<CadChangeView> {
  requirePersonDecision('applying a change to the open model')
  await requireCadProject(session, projectId, 'project:edit')
  return whilePersonWaits(() => applyDecided(session, projectId, changeId, without))
}

async function applyDecided(session: AuthorizedSession, projectId: string, changeId: string, without: readonly string[]): Promise<CadChangeView> {
  const owner = personOf(session)
  const endsAt = Date.now() + DECISION_WAIT_MS
  await releaseCalls(owner, new Date())
  const change = await changeOf(owner, projectId, changeId)
  if (change.status !== 'previewed') return viewOf(owner, change)
  requireOpen(change)
  requireSeenInFull(change, without)
  const model = await modelOfChange(owner, change)
  const writing =
    without.length > 0 ? await selectionOf(owner, model, change, without, endsAt) : { input: change.input, basis: change.basis, leftOutRows: [] }
  if (writing) noted(owner, change, 'cad_change_approved', { rows: change.changes.length - writing.leftOutRows.length, left_out: writing.leftOutRows.length })
  if (writing) await write(owner, model, change, writing, endsAt)
  const settled = await changeOf(owner, projectId, changeId)
  if (settled.status === 'applied') await seenPlainly(owner, model)
  if (settled.status === 'previewed') {
    requireOpen(settled)
    if (settled.outcome?.error) throw callFailure(settled.outcome.error)
  }
  if (writing && settled.outcome?.error?.code === 'drift' && !settled.outcome.conflicts) await explainDrift(owner, model, change, writing, endsAt)
  return getChange(session, projectId, changeId)
}

async function requireUntouched(
  owner: CadOwner,
  model: LiveModel,
  change: CadChange,
  inverse: Inverse,
  wouldChange: readonly CadChangeRow[],
  endsAt: number
): Promise<{ alreadyFormer: boolean }> {
  const guids = elementsToRemember(inverse.undo) ?? []
  const now = stepsNow(inverse.applied, inverse.undo, await readStates(owner, model, guids, timeLeft(endsAt, READ_MS)))
  const conflicts = editedSince(change, inverse, wouldChange, now)
  if (conflicts.length > 0) throw editedMeanwhile(namesOf(conflicts), conflicts)
  const knownFormer = inverse.undo.length > 0 && now.allFormer && inverse.created.length === 0 && !wouldChange.some((row) => row.action === 'set')
  return { alreadyFormer: wouldChange.length === 0 || knownFormer }
}

async function undoneByProgram(owner: CadOwner, model: LiveModel, change: CadChange, endsAt: number): Promise<CadUndone | null> {
  if (!change.trail || !isOnUndoList(change)) return null
  const { appliedIn: _, ...trail } = change.trail
  const answer = cadUndoneSchema.safeParse(await ask(owner, model, { kind: 'undo', input: { trail }, timeoutMs: timeLeft(endsAt) }))
  if (!answer.success) throw new UpstreamError('The CAD program sent an answer that could not be read.')
  if (answer.data.why !== 'not_last') return answer.data
  const now = await changeOf(owner, change.projectId, change.id)
  const zonesFollowed = now.trail?.steps.length !== change.trail?.steps.length
  return zonesFollowed ? undoneByProgram(owner, model, now, endsAt) : answer.data
}

const namesIn = (change: CadChange, guids: readonly string[]): string => {
  const wanted = guidSet(guids)
  return namesOf(change.changes.filter((row) => row.guid && wanted.has(guidKey(row.guid))))
}

const revertOf = (change: CadChange, input: CadChangeInput) => ({
  projectId: change.projectId,
  projectKey: change.projectKey,
  cadProjectName: change.cadProjectName,
  input,
  basis: change.basis,
  changes: [],
  conversationId: change.conversationId,
  revertOf: change.id,
})

async function settleUndone(owner: CadOwner, change: CadChange, { takenBack, elements }: CadUndone): Promise<CadChange> {
  const standing = await standingRevert(owner, change.id)
  if (standing) return standing
  const { change: revert } = await insertChange(owner, revertOf(change, { title: revertTitle(change), properties: [], steps: [] }))
  const left = takenBack ? null : notAsBefore(namesIn(change, elements), elements)
  await settleUnsent(
    owner,
    revert.id,
    left
      ? { status: 'unknown', outcome: { error: { code: 'internal', message: left.message, changed: 'unknown' } } }
      : { status: 'applied', outcome: { verified: 0, unverified: 0, alsoChanged: [] } }
  )
  for (const id of [revert.id, change.id]) await tellChange(owner, { id, projectId: change.projectId })
  if (left) noted(owner, change, 'cad_change_refused', { code: 'internal', changed: 'unknown', card_open: false })
  else noted(owner, change, 'cad_change_taken_back', { by: 'undone_in_program' })
  if (left) throw left
  return changeOf(owner, change.projectId, revert.id)
}

export async function revertChange(session: AuthorizedSession, projectId: string, changeId: string): Promise<CadChangeView> {
  requirePersonDecision('taking back a change in the open model')
  await requireCadProject(session, projectId, 'project:edit')
  return whilePersonWaits(() => revertDecided(session, projectId, changeId))
}

async function revertDecided(session: AuthorizedSession, projectId: string, changeId: string): Promise<CadChangeView> {
  const owner = personOf(session)
  const endsAt = Date.now() + DECISION_WAIT_MS
  await releaseCalls(owner, new Date())
  const change = await changeOf(owner, projectId, changeId)
  const standing = await standingRevert(owner, changeId)
  if (standing) return changeView(standing)
  if (change.status !== 'applied' || change.revertOf) throw notRevertible('not_applied')
  const inverse = inverseOf(change)
  if (typeof inverse === 'string' && !isOnUndoList(change)) throw notRevertible(inverse)
  const model = await modelOfChange(owner, change)
  await seenPlainly(owner, model)
  const undone = await undoneByProgram(owner, model, change, endsAt)
  if (undone && undone.why !== 'not_last') return changeView(await settleUndone(owner, change, undone))
  if (typeof inverse === 'string') throw undone ? notLastStep(namesIn(change, undone.elements), undone.elements) : notRevertible(inverse)
  const looking = async () => {
    const rehearsal = await rehearse(owner, model, inverse.input, timeLeft(endsAt, REHEARSE_MS))
    return { ...rehearsal, ...(await requireUntouched(owner, model, change, inverse, rehearsal.changes, endsAt)) }
  }
  const [seen] = await Promise.allSettled([looking()])
  const meanwhile = await standingRevert(owner, changeId)
  if (meanwhile) return changeView(meanwhile)
  if (seen.status === 'rejected') throw seen.reason
  const { basis, changes, picture, rehearsed, alreadyFormer } = seen.value
  const { change: revert } = await insertChange(owner, { ...revertOf(change, inverse.input), basis, changes: alreadyFormer ? [] : changes, picture, rehearsed })
  if (alreadyFormer) {
    await settleUnsent(owner, revert.id, { status: 'applied', outcome: { verified: 0, unverified: 0, alsoChanged: [] } })
    for (const id of [revert.id, change.id]) await tellChange(owner, { id, projectId })
    noted(owner, change, 'cad_change_taken_back', { by: 'already_former' })
    return getChange(session, projectId, revert.id)
  }
  try {
    await write(owner, model, revert, { input: inverse.input, basis, leftOutRows: [] }, endsAt)
  } catch (error) {
    await dropUnsent(owner, revert.id)
    throw error
  }
  const settled = await changeOf(owner, projectId, revert.id)
  if (settled.status !== 'previewed') return changeView(settled)
  await dropUnsent(owner, revert.id)
  const other = await standingRevert(owner, changeId)
  if (!other) throw noAnswer()
  return changeView(other)
}

async function standingRevert(owner: CadOwner, changeId: string): Promise<CadChange | null> {
  const latest = (await latestReverts(owner, [changeId])).get(changeId)
  return standsAsRevert(latest) ? latest : null
}

const REVEAL_MS = 20_000

export async function revealFile(session: AuthorizedSession, projectId: string, changeId: string, path: string, signal?: AbortSignal): Promise<{ revealed: true }> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const change = await changeOf(owner, projectId, changeId)
  const written = change.unrehearsed.flatMap(({ touches = [] }) => touches).filter(({ does }) => does === 'writes' || does === 'replaces')
  if (change.status !== 'applied' || !written.some(({ what }) => what === path)) throw notWrittenByChange()
  await ask(owner, await modelOfChange(owner, change), { kind: 'reveal', input: { path }, timeoutMs: REVEAL_MS }, signal)
  return { revealed: true }
}

export async function dismissChange(session: AuthorizedSession, projectId: string, changeId: string): Promise<void> {
  const owner = personOf(session)
  if (!(await closePreview(owner, projectId, changeId, 'dismissedAt'))) return
  await tellChange(owner, { id: changeId, projectId })
  const change = await findChange(owner, projectId, changeId)
  if (change) noted(owner, change, 'cad_change_dismissed', { by: 'person' })
}

export async function withdrawChange(session: AuthorizedSession, projectId: string, changeId: string): Promise<CadChangeView> {
  await requireCadProject(session, projectId, 'project:edit')
  const owner = personOf(session)
  const withdrawn = await closePreview(owner, projectId, changeId, 'withdrawnAt')
  if (withdrawn) {
    await withdrawProposalsOf(owner, [changeId])
    await tellChange(owner, { id: changeId, projectId })
  }
  const change = await changeOf(owner, projectId, changeId)
  if (withdrawn) noted(owner, change, 'cad_change_dismissed', { by: 'agent' })
  if (WRITTEN.includes(change.status)) throw alreadyDecided(titleOf(change))
  return viewOf(owner, change)
}
