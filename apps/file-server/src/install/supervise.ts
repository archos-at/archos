import { type ChildProcess, spawn } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { type Log, openLog } from '../link/log.ts'
import { PINNED_KEYS, type ReleaseKeys } from '../update/release.ts'
import { startedBySupervisor, SUPERVISED, type ToSupervisor } from '../update/supervised.ts'
import { countStart, newestPublishedProgram, goBack, readVersions, settle } from '../update/versions.ts'
import { showVersionInApps } from './windows.ts'

export interface SupervisorTimes {
  firstWaitMs: number
  longestWaitMs: number
  steadyMs: number
  reportInMs: number
  goodbyeMs: number
}

const TIMES: SupervisorTimes = { firstWaitMs: 1_000, longestWaitMs: 60_000, steadyMs: 300_000, reportInMs: 600_000, goodbyeMs: 20_000 }
const MOST_STARTS_ON_TRIAL = 3
const MOST_ERROR_CHARACTERS = 20_000
const LAST_WORDS_MS = 100

export interface SupervisorOptions {
  dataFolder: string
  installed?: string
  run?: readonly string[]
  signal: AbortSignal
  times?: SupervisorTimes
  log?: Log
  keys?: ReleaseKeys
}

export const serviceLogPath = (dataFolder: string): string => join(dataFolder, 'log', 'service.log')

/** Keeps one program running below itself. It never changes itself, so a bad version cannot take away the way back. */
export async function supervise(options: SupervisorOptions): Promise<void> {
  if (startedBySupervisor) throw new Error('A supervised program never supervises.')
  await new Supervisor(options).watch()
}

class Supervisor {
  private readonly folder: string
  private readonly installed: string
  private readonly run: readonly string[]
  private readonly signal: AbortSignal
  private readonly times: SupervisorTimes
  private readonly log: Log
  private readonly keys: ReleaseKeys

  constructor({ dataFolder, installed = process.execPath, run = ['run'], signal, times = TIMES, log = openLog(serviceLogPath(dataFolder)), keys = PINNED_KEYS }: SupervisorOptions) {
    this.folder = dataFolder
    this.installed = installed
    this.run = run
    this.signal = signal
    this.times = times
    this.log = log
    this.keys = keys
  }

  async watch(): Promise<void> {
    let quickEnds = 0
    while (!this.signal.aborted) {
      const began = Date.now()
      const ended = await this.once()
      if (this.signal.aborted) return
      if (ended === 'changed') quickEnds = 0
      else {
        quickEnds = Date.now() - began >= this.times.steadyMs ? 0 : quickEnds + 1
        await this.pause(Math.min(this.times.longestWaitMs, this.times.firstWaitMs * 2 ** Math.min(quickEnds, 16)))
      }
    }
  }

  /** One life of the program. `changed` when another version is to follow at once. */
  private async once(): Promise<'ended' | 'changed'> {
    if (readVersions(this.folder).trying && countStart(this.folder) > MOST_STARTS_ON_TRIAL) return this.back('kept ending')
    const { path, version } = await newestPublishedProgram(this.folder, this.installed, this.keys)
    const child = spawn(path, [...this.run], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { ...process.env, [SUPERVISED]: '1', FILE_SERVER_DATA: this.folder },
      windowsHide: true,
    })
    this.log('program.started', { version: version ?? 'installed', pid: child.pid })
    const life = follow(child)
    let verdict = 'ended' as 'ended' | 'changed' | 'silent'
    const stop = () => void this.stop(child, life.ended)
    const patience = readVersions(this.folder).trying
      ? setTimeout(() => {
          verdict = 'silent'
          stop()
        }, this.times.reportInMs)
      : undefined
    child.on('message', (message: ToSupervisor) => {
      if (message === 'reported-in') {
        clearTimeout(patience)
        if (settle(this.folder)) {
          this.log('version.settled', { version })
          if (version) showVersionInApps(version)
        }
      }
      if (message === 'restart') {
        verdict = 'changed'
        stop()
      }
    })
    this.signal.addEventListener('abort', stop, { once: true })
    if (this.signal.aborted) stop()
    const { code, signal, fault } = await life.ended
    this.signal.removeEventListener('abort', stop)
    clearTimeout(patience)
    this.log('program.ended', { code, signal, fault: this.signal.aborted || verdict === 'changed' ? undefined : fault })
    return verdict === 'silent' ? this.back('did not report in') : verdict
  }

  private back(reason: string): 'changed' {
    const left = goBack(this.folder)
    this.log('version.left', { version: left, reason })
    return 'changed'
  }

  private async stop(child: ChildProcess, ended: Promise<unknown>): Promise<void> {
    if (child.connected) child.send('stop', () => {})
    else child.kill()
    const waited = new AbortController()
    await Promise.race([ended, sleep(this.times.goodbyeMs, undefined, { signal: waited.signal }).catch(() => {})])
    waited.abort()
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }

  private async pause(ms: number): Promise<void> {
    await sleep(ms, undefined, { signal: this.signal }).catch(() => {})
  }
}

interface End {
  code: number | null
  signal: string | null
  fault?: string
}

function follow(child: ChildProcess): { ended: Promise<End> } {
  let said = ''
  child.stderr?.setEncoding('utf8').on('data', (part: string) => {
    said = (said + part).slice(-MOST_ERROR_CHARACTERS)
  })
  const ended = new Promise<End>((resolve) => {
    child.once('error', (error: NodeJS.ErrnoException) => resolve({ code: null, signal: null, fault: error.code ?? error.name }))
    child.once('exit', (code, signal) => setTimeout(() => resolve({ code, signal, fault: faultIn(said) }), LAST_WORDS_MS))
  })
  return { ended }
}

/** What kind of fault it was and where in the program. Its message can name a file of the office and stays out. */
export function faultIn(said: string): string | undefined {
  const lines = said.split(/\r?\n/)
  const kind = lines.map((line) => /^(?:Uncaught )?([A-Za-z]*Error)\b/.exec(line)?.[1]).find(Boolean) ?? /^FATAL ERROR: ([A-Za-z :-]+)/m.exec(said)?.[1]
  const at = lines.filter((line) => /^\s+at /.test(line)).slice(0, 3).map((line) => line.trim().replace(/\(?(?:file:\/\/)?[^\s()]*[\\/]([^\\/()]+)\)?$/, '($1)'))
  return kind || at.length > 0 ? [kind ?? 'Fault', ...at].join(' ') : undefined
}
