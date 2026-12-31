import { createHash } from 'node:crypto'
import { chmodSync, createReadStream, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { readIfThere, writePrivateFile } from '../config/private-file.ts'
import { type Envelope, openEnvelope, PINNED_KEYS, programIn, type ReleaseKeys } from './release.ts'

const VERSIONS_FOLDER = 'versions'
const STATE_FILE = 'state.json'
const RELEASE_FILE = 'release.json'
/** A version that did not report in is left alone this long, in case the network was to blame and not the version. */
const FAILED_FOR_MS = 7 * 24 * 60 * 60 * 1000

const stateSchema = z.object({
  current: z.string().nullable().default(null),
  /** Set from the start of a new version until it has reached the workspace once. */
  trying: z.object({ previous: z.string().nullable(), starts: z.number().int() }).nullable().default(null),
  failed: z.record(z.string(), z.string()).default({}),
})
export type VersionState = z.infer<typeof stateSchema>

export const versionsFolder = (dataFolder: string): string => join(dataFolder, VERSIONS_FOLDER)
const statePath = (dataFolder: string): string => join(versionsFolder(dataFolder), STATE_FILE)

export function readVersions(dataFolder: string): VersionState {
  try {
    return stateSchema.parse(JSON.parse(readIfThere(statePath(dataFolder)) ?? '{}'))
  } catch {
    return stateSchema.parse({})
  }
}

function write(dataFolder: string, state: VersionState): VersionState {
  writePrivateFile(statePath(dataFolder), `${JSON.stringify(state, null, 2)}\n`)
  return state
}

const fileName = process.platform === 'win32' ? 'file-server.exe' : 'file-server'
export const programOf = (dataFolder: string, version: string): string => join(versionsFolder(dataFolder), version, fileName)

export function folderFor(dataFolder: string, version: string): string {
  const folder = join(versionsFolder(dataFolder), version)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  return folder
}

async function digestOf(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

const releaseOf = (dataFolder: string, version: string): string => join(versionsFolder(dataFolder), version, RELEASE_FILE)

export const keepRelease = (dataFolder: string, version: string, envelope: Envelope): void => writePrivateFile(releaseOf(dataFolder, version), JSON.stringify(envelope))

/** What lies in the data folder proves nothing by itself: a version starts only while a pinned key vouches for its hash. */
async function isPublished(dataFolder: string, version: string, keys: ReleaseKeys): Promise<boolean> {
  try {
    const { manifest } = openEnvelope(JSON.parse(readIfThere(releaseOf(dataFolder, version)) ?? 'null'), keys)
    return manifest.version === version && (await digestOf(programOf(dataFolder, version))) === programIn(manifest).sha256
  } catch {
    return false
  }
}

export async function newestPublishedProgram(dataFolder: string, installed: string, keys: ReleaseKeys = PINNED_KEYS): Promise<{ path: string; version: string | null }> {
  for (;;) {
    const { current } = readVersions(dataFolder)
    if (!current) return { path: installed, version: null }
    if (await isPublished(dataFolder, current, keys)) return { path: programOf(dataFolder, current), version: current }
    if (!goBack(dataFolder)) write(dataFolder, { ...readVersions(dataFolder), current: null })
  }
}

export function hasFailed(dataFolder: string, version: string, now = Date.now()): boolean {
  const at = readVersions(dataFolder).failed[version]
  return at !== undefined && now - Date.parse(at) < FAILED_FOR_MS
}

export function tryVersion(dataFolder: string, version: string): void {
  if (process.platform !== 'win32') chmodSync(programOf(dataFolder, version), 0o700)
  const state = readVersions(dataFolder)
  const previous = state.trying ? state.trying.previous : state.current
  write(dataFolder, { ...state, current: version, trying: { previous, starts: 0 } })
}

export function countStart(dataFolder: string): number {
  const state = readVersions(dataFolder)
  if (!state.trying) return 0
  const starts = state.trying.starts + 1
  write(dataFolder, { ...state, trying: { ...state.trying, starts } })
  return starts
}

export function settle(dataFolder: string): boolean {
  const state = readVersions(dataFolder)
  if (!state.trying) return false
  write(dataFolder, { ...state, trying: null })
  removeOthers(dataFolder, state.current)
  return true
}

export function goBack(dataFolder: string, now = new Date()): string | null {
  const { current, trying, failed } = readVersions(dataFolder)
  if (!current || !trying) return null
  write(dataFolder, { current: trying.previous, trying: null, failed: { ...failed, [current]: now.toISOString() } })
  removeOthers(dataFolder, trying.previous)
  return current
}

function removeOthers(dataFolder: string, kept: string | null): void {
  for (const entry of readdirSync(versionsFolder(dataFolder), { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== kept) removeUnlessItStillRuns(join(versionsFolder(dataFolder), entry.name))
  }
}

function removeUnlessItStillRuns(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true })
  } catch {}
}
