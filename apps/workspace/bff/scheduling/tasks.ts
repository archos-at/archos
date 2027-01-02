import 'server-only'
import { ConcurrencyLimitStrategy, type HatchetClient } from '@hatchet-dev/typescript-sdk/v1'
import { hatchetClient } from '@/lib/jobs-queue/orchestrator'
import { failureText } from '@/lib/jobs-queue/task'
import { runAsJobSlice } from '@/lib/jobs-queue/slice-scope'
import { runWithTenantSlot, withPlatformAccess } from '@/lib/db/tenant-context'
import { fireTaskDefinition, repairSchedules } from './fire-definition'
import { OFFICE_TIME_ZONE } from '@/lib/format'
import { FIRE_TASK_DEFINITION, type FireTaskDefinitionInput } from './scheduled-runs'
import * as sweeps from './sweeps'
import { sweepCadCalls } from '@/lib/cad/sweep'
import { sweepLeaversDevices } from '@/lib/cad/device-ending'
import { sweepCadStates } from '@/lib/cad/states/state-sweep'
import { sweepAbandoned } from '@/lib/file-server/call-repository'
import { sweepNewerStates } from '@/lib/file-server/newer-notices'
import { sweepOutages } from '@/lib/file-server/standing-notices'

// Engine v0.114.2, 2026-11-11: crons honour a `CRON_TZ=<IANA zone> ` prefix (orchestrator.integration.spec.ts).
const FIRES_PER_ORGANIZATION = 5

export type TaskDeclarer = Pick<HatchetClient, 'task'>

function inWorkerScope<T>(fn: () => Promise<T>): Promise<T> {
  return runWithTenantSlot(() => runAsJobSlice(fn))
}

export async function reportingOnlyTheClass<T>(task: string, category: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    console.error(`[scheduling] ${task} failed:`, error)
    throw new Error(failureText(category, error))
  }
}

export interface SweepSpec {
  name: string
  cron: string
  reason: string
  run: () => Promise<unknown>
  retries?: number
}

export function sweepTask(hatchet: TaskDeclarer, spec: SweepSpec) {
  return hatchet.task({
    name: spec.name,
    on: { cron: spec.cron },
    concurrency: { expression: `'${spec.name}'`, maxRuns: 1, limitStrategy: ConcurrencyLimitStrategy.CANCEL_NEWEST },
    executionTimeout: '10m',
    retries: spec.retries ?? 0,
    backoff: { factor: 2, maxSeconds: 60 },
    fn: async () => {
      await reportingOnlyTheClass(spec.name, 'sweep-failed', () =>
        inWorkerScope(() => withPlatformAccess(`${spec.name}: ${spec.reason}`, spec.run)),
      )
    },
  })
}

const SWEEPS: SweepSpec[] = [
  {
    name: 'runs-reconcile',
    cron: '* * * * *',
    reason: 'claims the still-active task_runs of every organization nothing has checked recently; each is reconciled inside its own organization',
    run: sweeps.reconcileRuns,
  },
  {
    name: 'reconcile-background-work',
    cron: '* * * * *',
    reason: 'lists the documents, report filings and mail imports of every organization left without a live job; each is recovered inside its own organization',
    run: sweeps.reconcileBackgroundWork,
  },
  {
    name: 'inbound-mail-sweep',
    cron: '* * * * *',
    reason:
      'lists the project mail of every organization left half-done, running out or past its keep (ADR-0137); each row is ' +
      'finished inside its own organization, and only the rows past their keep are deleted as the platform role',
    run: sweeps.sweepProjectMail,
  },
  {
    name: 'upload-sweep',
    cron: '* * * * *',
    reason: 'lists the open upload batches and owed quarantine audits of every organization; each is settled inside its own organization',
    run: sweeps.sweepUploads,
  },
  {
    name: 'page-settling',
    cron: '* * * * *',
    reason: 'lists the pages of every organization nobody has typed in for a while; each becomes current inside its own organization',
    run: sweeps.settlePages,
  },
  {
    name: 'upload-link-sweep',
    cron: '*/10 * * * *',
    reason:
      'lists the upload links of every organization past their life plus a margin; each staged copy is forgotten in its ' +
      'own organization and its row deleted, so an abandoned upload stops counting against the office’s quota',
    run: sweeps.sweepUploadLinks,
  },
  {
    name: 'cad-call-sweep',
    cron: '* * * * *',
    reason:
      'lists the people of every organization whose call to their CAD program nobody finished; each is released as that ' +
      'person: the change it carried is settled and the exported model it holds is deleted',
    run: () => sweepCadCalls(),
  },
  {
    name: 'file-server-sweep',
    cron: '* * * * *',
    reason:
      'deletes, for every organization, the questions to its file server whose asker is gone, with their answers, and the connection ' +
      'codes and holds past their time, and the lists of what was copied from it a week ago; nothing of them is read, and the files they brought are upload links with their own sweep',
    run: () => sweepAbandoned(new Date()),
  },
  {
    name: 'file-server-outages',
    cron: '19 * * * *',
    reason:
      'lists the file servers of every organization that projects depend on and that have not answered for a day; the ' +
      'administrators of each are told once an outage, inside their own organization',
    run: () => sweepOutages(new Date()),
  },
  {
    name: 'file-server-newer-states',
    cron: '37 * * * *',
    reason:
      'lists who copied files from the file server of every organization into which project; each copy is compared with the ' +
      'server as that person, with their rights, and they are told once of a later state, inside their own organization',
    run: () => sweepNewerStates(new Date()),
  },
  {
    name: 'cad-state-sweep',
    cron: '29 * * * *',
    reason:
      'lists the projects of every organization that hold states of a CAD model; each is thinned inside its own organization: ' +
      'old versions nobody tied anything to, then the elements no state names any more',
    run: () => sweepCadStates(),
  },
  {
    name: 'cad-device-sweep',
    cron: '47 * * * *',
    reason:
      'lists the people of every organization with a computer connected; whoever is no member of that organization any more ' +
      'has their computers ended, as that person',
    run: () => sweepLeaversDevices(),
  },
  {
    name: 'folder-placement-sweep',
    cron: '* * * * *',
    reason: 'lists the projects of every organization that restrict a folder; each is placed inside its own organization',
    run: sweeps.sweepPlacement,
  },
  {
    name: 'conversation-trace-erasure',
    cron: '* * * * *',
    reason: 'reads the deletion queue of every organization for erased chats whose Langfuse traces remain',
    run: sweeps.sweepConversationTraces,
  },
  {
    name: 'source-monitor',
    cron: '*/15 * * * *',
    reason:
      'reads the platform\'s published public sources whose monitor is due (ADR-0174); a changed source gets a draft ' +
      'change request for a reviewer, never a publish. Off unless the platform has source-monitors on',
    run: sweeps.sweepSourceMonitors,
  },
  {
    name: 'connector-directory',
    cron: '11 * * * *',
    reason:
      'keeps the copy of the public registry of MCP servers that every office searches: the registry asks for one reading an ' +
      'hour at most, an unfinished pass goes on with the next run, and a server withdrawn there is gone here within the hour',
    run: sweeps.sweepConnectorDirectory,
  },
  {
    name: 'agent-ask-expiry',
    cron: '*/5 * * * *',
    reason:
      'lists the asks of every organization still open past the longest a chat turn runs (their outcome notice was lost); ' +
      'each is ended inside its own organization',
    run: sweeps.sweepLostAsks,
  },
  {
    name: 'schedule-repair',
    cron: '*/5 * * * *',
    reason: 'finds the task definitions of every organization whose due time passed without a fire, or that have no scheduled run',
    run: repairSchedules,
  },
  {
    name: 'task-runs-prune',
    cron: '41 * * * *',
    reason: 'deletes the task_runs of every organization past the retention window',
    run: sweeps.pruneTaskRuns,
  },
  {
    name: 'golden-chats-prune',
    cron: '7 * * * *',
    reason: "queues the chats of the platform organization's golden runs for deletion a week after the case was asked",
    run: sweeps.sweepGoldenChats,
  },
  {
    name: 'usage-export',
    cron: '*/10 * * * *',
    reason: 'sums the usage ledger of every organization per hour for PostHog; each budget snapshot is read inside its organization',
    run: sweeps.sweepUsageExport,
    retries: 2,
  },
  {
    name: 'office-model-keys',
    cron: '*/10 * * * *',
    reason:
      'reads which office holds which OpenRouter key; each key is created, limited to its budget and compared with the ' +
      'ledger inside its own organization, and the key of an office WorkOS no longer knows is disabled',
    run: sweeps.maintainOfficeKeys,
  },
  {
    name: 'trace-retention',
    cron: '17 2 * * *',
    reason: 'deletes the Langfuse traces of every organization older than the retention window',
    run: sweeps.sweepTraceRetention,
    retries: 3,
  },
  {
    name: 'download-log-retention',
    cron: '37 2 * * *',
    reason: 'deletes the download log entries of every organization past its retention',
    run: sweeps.sweepDownloadLogRetention,
    retries: 3,
  },
  {
    name: 'collaboration-retention',
    cron: '23 * * * *',
    reason:
      'deletes the inbox items of every organization past their retention, and the grants, mention requests and inbox ' +
      'items of every organization whose conversation or document is gone',
    run: sweeps.sweepCollaborationRetention,
  },
  {
    name: 'platform-lessons-sweep',
    cron: '53 * * * *',
    reason: 'the lesson pipeline distills reports from every tenant into anonymized fleet-wide lessons',
    run: sweeps.sweepPlatformLessons,
  },
  {
    name: 'frist-reminder',
    cron: `CRON_TZ=${OFFICE_TIME_ZONE} 45 6 * * *`,
    reason: 'one grouped read of the organizations with a mark whose Frist is near or past; each job is enqueued inside its own organization',
    run: sweeps.sweepFristReminder,
    retries: 3,
  },
  {
    name: 'base-knowledge-new-editions',
    cron: `CRON_TZ=${OFFICE_TIME_ZONE} 13 5 * * *`,
    reason:
      'lists the organizations holding confirmed standards of their own; each resolves inside its own organization which ' +
      'edition binds for its active projects and tells whoever manages its office shelf when its copy no longer does',
    run: sweeps.sweepNewEditions,
    retries: 2,
  },
]

export function fireTask(hatchet: TaskDeclarer) {
  return hatchet.task({
    name: FIRE_TASK_DEFINITION,
    concurrency: {
      expression: 'input.organization_id',
      maxRuns: FIRES_PER_ORGANIZATION,
      limitStrategy: ConcurrencyLimitStrategy.GROUP_ROUND_ROBIN,
    },
    executionTimeout: '5m',
    retries: 0,
    fn: async (input: FireTaskDefinitionInput) => {
      const outcome = await reportingOnlyTheClass(FIRE_TASK_DEFINITION, 'fire-failed', () => inWorkerScope(() => fireTaskDefinition(input)))
      return { fired: outcome.fired, reason: outcome.reason ?? '' }
    },
  })
}

export function schedulingTasks(hatchet: TaskDeclarer = hatchetClient()) {
  return [fireTask(hatchet), ...SWEEPS.map((spec) => sweepTask(hatchet, spec))]
}
