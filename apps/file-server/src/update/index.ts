import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, renameSync, rmSync } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { readConfig } from '../config/config.ts'
import { dataFolder } from '../config/data-folder.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { type Answer, Network, readJson } from '../link/network.ts'
import { type Log, noLog } from '../link/log.ts'
import { type Artifact, laterThan, offeredProgram, type Offer, offerSchema, PINNED_KEYS, type ReleaseKeys, Untrusted } from './release.ts'
import { askForRestart, isSupervised } from './supervised.ts'
import { folderFor, hasFailed, keepRelease, programOf, tryVersion } from './versions.ts'

export { followSupervisor, reportIn } from './supervised.ts'

export type UpdateOutcome = 'none' | 'not_here' | 'not_later' | 'failed_before' | 'waiting' | 'busy' | 'refused' | 'started'

export interface UpdateSurroundings {
  dataFolder?: string
  log?: Log
  version?: string
  keys?: ReleaseKeys
}

const SILENT_MS = 60_000
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const MOST_REDIRECTS = 5
/** A virus scanner reads the whole program before its first start. */
const PROBE_MS = 120_000
const FIRST_WAIT_MS = 60_000
const LONGEST_WAIT_MS = 6 * 60 * 60 * 1000
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

let working = false
let tries = 0
let notBefore = 0

/** Fetched, its signature and hash checked, started once, and only then handed to the supervisor. Never throws: the office keeps what works. */
export async function updateIfOffered(update: unknown, surroundings: UpdateSurroundings = {}): Promise<UpdateOutcome> {
  const { dataFolder: folder = dataFolder(), log = noLog, version = PROGRAM_VERSION, keys = PINNED_KEYS } = surroundings
  const offered = offerSchema.safeParse(update)
  if (!offered.success) return 'none'
  const offer = offered.data
  if (!isSupervised()) return 'not_here'
  if (!laterThan(offer.version, version)) return 'not_later'
  if (hasFailed(folder, offer.version)) return 'failed_before'
  if (working) return 'busy'
  if (Date.now() < notBefore) return 'waiting'
  working = true
  try {
    await take(offer, { folder, keys })
    log('update.ready', { version: offer.version })
    askForRestart()
    return 'started'
  } catch (error) {
    notBefore = Date.now() + Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** tries)
    tries = Math.min(tries + 1, 20)
    log('update.refused', { version: offer.version, reason: error instanceof Untrusted ? error.message : String((error as NodeJS.ErrnoException).code ?? (error as Error).name) })
    return 'refused'
  } finally {
    working = false
  }
}

async function take(offer: Offer, { folder, keys }: { folder: string; keys: ReleaseKeys }): Promise<void> {
  const network = new Network(readConfig(folder).proxy)
  const target = programOf(folder, offer.version)
  const draft = `${target}.part`
  try {
    const release = safeAddress(offer.url)
    const { program, envelope } = offeredProgram(offer, await readJson(await get(network, release)), { keys })
    folderFor(folder, offer.version)
    await fetchProgram(await get(network, new URL(program.file, release)), program, draft)
    renameSync(draft, target)
    await runsHere(target, offer.version)
    keepRelease(folder, offer.version, envelope)
    tryVersion(folder, offer.version)
  } finally {
    rmSync(draft, { force: true })
    network.close()
  }
}

function safeAddress(written: string): URL {
  const address = new URL(written)
  const allowed = address.protocol === 'https:' || (address.protocol === 'http:' && LOCAL_HOSTS.has(address.hostname))
  if (!allowed) throw new Untrusted('address')
  return address
}

async function get(network: Network, address: URL, redirects = MOST_REDIRECTS): Promise<Answer> {
  const answer = await network.ask(address.href, { method: 'GET', silentMs: SILENT_MS })
  if (answer.status === 200) return answer
  answer.body.resume()
  const { location } = answer.headers
  if (REDIRECTS.has(answer.status) && location && redirects > 0) return get(network, safeAddress(new URL(location, address).href), redirects - 1)
  throw Object.assign(new Error('download'), { code: `HTTP_${answer.status}` })
}

export async function fetchProgram(answer: Pick<Answer, 'body'>, program: Pick<Artifact, 'bytes' | 'sha256'>, path: string): Promise<void> {
  const hash = createHash('sha256')
  let size = 0
  const checked = new Transform({
    transform(part: Buffer, _encoding, done) {
      size += part.byteLength
      hash.update(part)
      done(size > program.bytes ? new Untrusted('size') : null, part)
    },
  })
  await pipeline(answer.body, checked, createWriteStream(path, { mode: 0o700 }))
  if (size !== program.bytes || hash.digest('hex') !== program.sha256) throw new Untrusted('hash')
}

/** Whether the program starts on this computer at all and is what it says. */
async function runsHere(path: string, version: string): Promise<void> {
  const { stdout } = await promisify(execFile)(path, ['--version'], { timeout: PROBE_MS, windowsHide: true, encoding: 'utf8' })
  if (!stdout.split(/\s+/).includes(version)) throw new Untrusted('version')
}
