import 'server-only'
import { randomUUID } from 'node:crypto'
import { withTenant } from '@/lib/db/tenant-context'
import type { StartingRun, TaskDefinition } from '@/lib/db/schema/task-model'
import { fetchBackendJobOutcome, JobSubmitUnansweredError } from '@/lib/jobs/backend-client'
import { fireScheduledJob, recordStartedRun, requireFireableNow } from '@/lib/jobs/service'
import { RunPostponedError, type WaitUntil } from '@/lib/jobs/scheduled-start'
import { nextDue } from './next-due'
import { report } from './log'
import { advanceDueDefinition, claimStartsCutShort, dropStart, findDefinitionsToRepair, postponeDefinition, retakeStart } from './repository'
import { finishStartSoon, syncScheduledRun, type FireTaskDefinitionInput } from './scheduled-runs'

export type FireDefinitionOutcome = Awaited<ReturnType<typeof fireScheduledJob>> | { fired: false; reason: 'not-due' | 'invalid' | 'postponed' }

const MINUTE = 60_000
export const WAITS_BEFORE_RETRY = [1, 4, 10].map((minutes) => minutes * MINUTE)
export const WAITS_BEFORE_ASKING = [1, 4].map((minutes) => minutes * MINUTE)
const LONGEST_WAIT = 15 * MINUTE

export function waitUntilFor(attempt: number, nextTurn: Date | null, now: Date): WaitUntil {
  return (retryAfterSeconds) => {
    const wait = WAITS_BEFORE_RETRY[attempt]
    if (wait === undefined) return null
    const until = new Date(now.getTime() + Math.min(Math.max(wait, (retryAfterSeconds ?? 0) * 1000), LONGEST_WAIT))
    return nextTurn && until >= nextTurn ? null : until
  }
}

async function start(definition: TaskDefinition, starting: StartingRun, attempt: number, now: Date): Promise<FireDefinitionOutcome> {
  const { runId, dueAt } = starting
  const askIn = WAITS_BEFORE_ASKING[attempt]
  try {
    const outcome = await fireScheduledJob(definition, {
      dueAt: new Date(dueAt),
      waitUntil: waitUntilFor(attempt, definition.nextRunAt, now),
      startingRunId: runId,
      mayAskAgain: askIn !== undefined,
    })
    if (outcome.reason === 'disabled') await dropStart(definition, runId)
    return outcome
  } catch (error) {
    if (error instanceof JobSubmitUnansweredError && askIn !== undefined) {
      await finishStartSoon(definition, starting, new Date(now.getTime() + askIn), attempt + 1)
      return { fired: false, reason: 'postponed' }
    }
    if (!(error instanceof RunPostponedError)) throw error
    const waiting = await postponeDefinition(definition, error.until)
    if (waiting) await syncScheduledRun(waiting, now, { attempt: String(attempt + 1), first_due_at: dueAt })
    else await dropStart(definition, runId)
    return { fired: false, reason: 'postponed' }
  }
}

/** Asks the agent host first: a run it knows is recorded, and only one it never got is started. */
async function finishStart(cutShort: Pick<StartingRun, 'runId' | 'takenAt'>, input: FireTaskDefinitionInput, now: Date): Promise<FireDefinitionOutcome> {
  const definition = await retakeStart(input.definition_id, input.organization_id, cutShort, now)
  if (!definition?.startingRun) return { fired: false, reason: 'not-due' }
  if (await fetchBackendJobOutcome(cutShort.runId, input.organization_id)) {
    await recordStartedRun(definition, definition.startingRun)
    return { fired: true, jobId: cutShort.runId }
  }
  return start(definition, definition.startingRun, Number(input.attempt ?? 0), now)
}

export function fireTaskDefinition(input: FireTaskDefinitionInput, now: Date = new Date()): Promise<FireDefinitionOutcome> {
  return withTenant({ organizationId: input.organization_id }, async () => {
    // Throws while WorkOS cannot be read: the definition stays due and the repair sweep fires it later.
    await requireFireableNow(input.definition_id, input.organization_id)
    if (input.starting_run_id && input.taken_at) return finishStart({ runId: input.starting_run_id, takenAt: input.taken_at }, input, now)
    const taken = await advanceDueDefinition(
      input.definition_id,
      input.organization_id,
      new Date(input.due_at),
      (row) => nextDue(row, now),
      ({ trigger, dueAt }) => ({
        runId: randomUUID(),
        dueAt: (trigger === 'once' && dueAt ? dueAt : new Date(input.first_due_at ?? input.due_at)).toISOString(),
        takenAt: now.toISOString(),
      }),
    )
    if (!taken) return { fired: false, reason: 'not-due' }
    await syncScheduledRun(taken.definition, now)
    if (!taken.definition.startingRun) return { fired: false, reason: 'invalid' }
    return start(taken.definition, taken.definition.startingRun, Number(input.attempt ?? 0), now)
  })
}

/** Longer than a fire may run (`fireTask` in tasks.ts), so a start this old has nobody working on it. */
export const START_CUT_SHORT_AFTER_MINUTES = 6
export const REPAIR_GRACE_MINUTES = 3
export const REPAIR_BATCH = 500

export async function repairSchedules(now: Date = new Date()): Promise<number> {
  const missing = await findDefinitionsToRepair(REPAIR_GRACE_MINUTES, REPAIR_BATCH)
  for (const definition of missing) {
    await withTenant({ organizationId: definition.organizationId }, () => syncScheduledRun(definition, now))
  }
  const cutShort = await claimStartsCutShort(new Date(now.getTime() - START_CUT_SHORT_AFTER_MINUTES * MINUTE), now, REPAIR_BATCH)
  for (const definition of cutShort) {
    if (definition.startingRun) await finishStartSoon(definition, definition.startingRun, now)
  }
  if (cutShort.length > 0) report(`schedule repair: finishing ${cutShort.length} start(s) whose worker ended before a run was recorded`)
  if (missing.length > 0) report(`schedule repair: scheduled ${missing.length} definition(s) that were overdue or had no scheduled run`)
  return missing.length
}
