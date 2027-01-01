import { statSync } from 'node:fs'
import { type Config, configPath, readConfig } from '../config/config.ts'
import { privateFolder } from '../config/private-file.ts'
import { Problem } from '../config/problem.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import type { FileServer, ServerOptions } from '../server.ts'
import { type Log, logPath, openLines, openLog, withoutNames } from './log.ts'
import { faultOf, keepLinked, type LinkState } from './link.ts'
import { Network, trustSystemCertificates } from './network.ts'
import { recordPath } from './record.ts'
import { isRunning, readStatus, updateWithoutPaths, type Status, type UpdateNews, writeStatus } from './status.ts'
import { proxyFor } from './system-proxy.ts'
import { pause } from './waiting.ts'
import { Workspace } from './workspace.ts'

const LOOK_AT_CONFIG_MS = 2_000
const SIGN_OF_LIFE_MS = 20_000
const PROGRESS_MS = 2_000
const ENDED_WAIT_MS = 60 * 60_000

export interface ServiceOptions {
  dataFolder: string
  startServer: (options: ServerOptions) => FileServer
  signal: AbortSignal
  onContact?: () => void
  onUpdate?: (offer: unknown, log: Log) => void
  updateNews?: () => UpdateNews | null | undefined
  log?: Log
  endedWaitMs?: number
}

export async function runService(options: ServiceOptions): Promise<void> {
  const { dataFolder, signal } = options
  privateFolder(dataFolder)
  const before = readStatus(dataFolder)
  if (isRunning(before) && before.pid !== process.pid) throw new Problem('already_running', { pid: String(before.pid) })
  const log = options.log ?? openLog(logPath(dataFolder))
  trustSystemCertificates()
  log('service.started', { version: PROGRAM_VERSION, platform: process.platform, node: process.version })
  // Between two settings nothing else is open, and Node.js ends a process that waits for nothing.
  const alive = setInterval(() => {}, SIGN_OF_LIFE_MS)
  try {
    while (!signal.aborted) await underOneConfig(options, log)
  } finally {
    clearInterval(alive)
  }
  log('service.stopped')
}

async function underOneConfig(options: ServiceOptions, log: Log): Promise<void> {
  const { dataFolder, signal } = options
  const written = configStamp(dataFolder)
  const changed = new AbortController()
  const until = AbortSignal.any([signal, changed.signal])
  const watching = watchConfig(dataFolder, written, until).then(() => changed.abort())
  try {
    const config = readConfig(dataFolder)
    if (config.connection) await linked(options, config, log, until)
    else {
      reporter(dataFolder, () => ({ folders: [], reading: null }), until)({ state: 'not_connected', problem: null })
      log('service.waits', { for: 'connection' })
    }
  } catch (error) {
    const problem = error instanceof Problem ? { kind: error.kind, details: error.details } : { kind: 'config_broken', details: { path: configPath(dataFolder) } }
    log('service.fault', { problem: problem.kind, ...faultOf(error) })
    reporter(dataFolder, () => ({ folders: [], reading: null }), until)({ state: 'config', problem })
  }
  await watching
}

/** An ended connection is tried again after a rest: the workspace may have ended it by mistake, and nobody should have to walk to the server for that. */
async function linked(options: ServiceOptions, config: Config, log: Log, signal: AbortSignal): Promise<void> {
  const { dataFolder, endedWaitMs = ENDED_WAIT_MS } = options
  let live = (): Live => ({ folders: [], reading: null })
  const report = reporter(dataFolder, () => live(), signal)
  report({ state: 'connecting', problem: null })
  while (!signal.aborted) {
    await oneLink(options, config, { log, signal, report, show: (now) => (live = now) })
    await pause(endedWaitMs, signal)
  }
}

type Live = Pick<Status, 'folders' | 'reading' | 'update'>

interface LinkSurroundings {
  log: Log
  signal: AbortSignal
  report: (told: Told) => void
  show: (live: () => Live) => void
}

async function oneLink(options: ServiceOptions, config: Config, { log, signal, report, show }: LinkSurroundings): Promise<void> {
  const { dataFolder } = options
  const { workspace: origin, token } = config.connection!
  const network = new Network(await proxyFor(origin, config.proxy))
  const record = openLines(recordPath(dataFolder))
  const server = options.startServer({ folders: config.folders, hidden: config.hidden, dataFolder, log: (line) => log('server', { line: withoutNames(line) }) })
  try {
    show(() => ({ folders: server.foldersAsFound(), reading: server.reading(), update: options.updateNews?.() }))
    log('link.started', { host: new URL(origin).host, folders: config.folders.length })
    await keepLinked({
      workspace: new Workspace(network, origin, token),
      server: {
        callTool: server.callTool.bind(server),
        reading: server.reading.bind(server),
        folders: server.folders.bind(server),
      },
      version: PROGRAM_VERSION,
      update: () => updateWithoutPaths(options.updateNews?.()),
      log,
      signal,
      onState: (state) => {
        report(state)
        if (state.state === 'connected') options.onContact?.()
      },
      onUpdate: (offer) => options.onUpdate?.(offer, log),
      onLooked: (looked) => record(`${JSON.stringify(looked)}\n`),
    })
  } finally {
    await server.stop()
    network.close()
  }
}

type Told = LinkState | { state: 'connecting' | 'not_connected' | 'config'; problem: Status['problem'] }

function reporter(dataFolder: string, live: () => Live, signal: AbortSignal): (told: Told) => void {
  let told: Told | null = null
  let since = new Date().toISOString()
  let lastContactAt = readStatus(dataFolder)?.lastContactAt ?? null
  let shown = { at: 0, found: '' }
  const found = ({ folders, reading }: Live) => JSON.stringify([reading?.waiting, folders.map(({ problem }) => problem)])
  const write = () => {
    if (!told) return
    const { folders, reading, update } = live()
    shown = { at: Date.now(), found: found({ folders, reading }) }
    const status: Status = { ...told, since, at: new Date().toISOString(), pid: process.pid, version: PROGRAM_VERSION, lastContactAt, folders, reading, update }
    try {
      writeStatus(dataFolder, status)
    } catch {
      // A full disk must not stop the answers.
    }
  }
  const timer = setInterval(() => {
    if (Date.now() - shown.at >= SIGN_OF_LIFE_MS || found(live()) !== shown.found) write()
  }, PROGRESS_MS)
  signal.addEventListener('abort', () => clearInterval(timer), { once: true })
  return (next) => {
    const now = new Date().toISOString()
    const changed = next.state !== told?.state || next.problem?.kind !== told.problem?.kind
    if (next.state !== told?.state) since = now
    if (next.state === 'connected') lastContactAt = now
    told = next
    if (changed) write()
  }
}

function configStamp(dataFolder: string): string {
  try {
    const { mtimeMs, ino, size } = statSync(configPath(dataFolder))
    return `${mtimeMs}:${ino}:${size}`
  } catch {
    return 'none'
  }
}

async function watchConfig(dataFolder: string, written: string, signal: AbortSignal): Promise<void> {
  while (!signal.aborted && configStamp(dataFolder) === written) await pause(LOOK_AT_CONFIG_MS, signal)
}
