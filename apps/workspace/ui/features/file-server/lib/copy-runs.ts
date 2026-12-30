import { ApiRequestError } from '@/adapters/api/api-error'
import { continueKeepRun, forgetKeepRun, listKeepRuns, readKeepRun, startKeepRun, stopKeepRun } from '@/adapters/api/file-server-client'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { isKeepRunWorking, type ContinueKeepRun, type KeepRunView, type StartKeepRun } from '@/lib/file-server/keep-runs/types'

const LOOK_EVERY_MS = 1_500
const GONE = 404
const NONE: readonly KeepRunView[] = []

/** The copies of many files a person has going in one project. The office's side works them; any page of the project shows how far they are. */
export class CopyRuns {
  private runs = NONE
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private asked: Promise<void> | null = null
  private following = false

  constructor(private readonly projectId: string) {}

  snapshot = (): readonly KeepRunView[] => this.runs

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) void this.look()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.rest()
    }
  }

  async startCopy(asked: StartKeepRun): Promise<KeepRunView> {
    return this.keepRun(await startKeepRun(this.projectId, asked))
  }

  async goOn(runId: string, asked: ContinueKeepRun = {}): Promise<void> {
    this.keepRun(await continueKeepRun(this.projectId, runId, asked))
  }

  async stop(runId: string): Promise<void> {
    this.keepRun(await stopKeepRun(this.projectId, runId))
  }

  async forget(runId: string): Promise<void> {
    await forgetKeepRun(this.projectId, runId)
    this.show(this.runs.filter(({ id }) => id !== runId))
  }

  private rest(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private show(runs: readonly KeepRunView[]): void {
    this.runs = runs
    for (const listener of [...this.listeners]) listener()
    if (runs.some(isKeepRunWorking) && this.listeners.size > 0 && !this.following) this.timer ??= setTimeout(() => void this.follow(), LOOK_EVERY_MS)
  }

  private keepRun(run: KeepRunView): KeepRunView {
    const known = this.runs.some(({ id }) => id === run.id)
    this.show(known ? this.runs.map((one) => (one.id === run.id ? run : one)) : [run, ...this.runs])
    return run
  }

  private look(): Promise<void> {
    this.asked ??= listKeepRuns(this.projectId)
      .then(async ({ runs }) => {
        const found = await Promise.all(runs.map((run) => readKeepRun(this.projectId, run.id, 0).catch(() => run)))
        const justStarted = this.runs.filter((run) => isKeepRunWorking(run) && !found.some(({ id }) => id === run.id))
        this.show([...justStarted, ...found])
      })
      .catch(() => undefined)
      .finally(() => {
        this.asked = null
      })
    return this.asked
  }

  private async follow(): Promise<void> {
    this.timer = null
    this.following = true
    const before = this.runs.filter(isKeepRunWorking)
    const now = await Promise.all(before.map((run) => this.readOn(run).catch((error: unknown) => (error instanceof ApiRequestError && error.status === GONE ? null : run))))
    this.following = false
    const newer = new Map(before.map((run, at) => [run, now[at]]))
    this.show(this.runs.flatMap((run) => (newer.has(run) ? (newer.get(run) ?? []) : run)))
    if (now.some((run) => run !== null && !isKeepRunWorking(run))) notifyDocumentsChanged()
  }

  private async readOn({ id, files }: KeepRunView): Promise<KeepRunView> {
    const run = await readKeepRun(this.projectId, id, files.length)
    return run.done < files.length ? readKeepRun(this.projectId, id, 0) : { ...run, files: [...files, ...run.files] }
  }
}

const ofProjects = new Map<string, CopyRuns>()

export function copyRunsOf(projectId: string): CopyRuns {
  const known = ofProjects.get(projectId) ?? new CopyRuns(projectId)
  ofProjects.set(projectId, known)
  return known
}

export const forgetCopyRuns = (): void => ofProjects.clear()
