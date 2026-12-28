import { execFile } from 'node:child_process'
import { copyFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readlinkSync, renameSync, rmSync, symlinkSync } from 'node:fs'
import { dirname } from 'node:path'
import { isSea } from 'node:sea'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { Problem } from '../config/problem.ts'
import { PROGRAM_VERSION } from '../config/product.ts'
import { laterThan } from '../update/release.ts'
import { readVersions, versionsFolder } from '../update/versions.ts'
import type { Places } from './places.ts'

const LOCKED_TRIES = 40
const LOCKED_WAIT_MS = 500
const PATIENCE_MS = 60_000

/** What a program file says it is, or null when it does not start. */
async function versionOf(program: string): Promise<string | null> {
  if (program === process.execPath) return PROGRAM_VERSION
  try {
    const { stdout } = await promisify(execFile)(program, ['--version'], { timeout: PATIENCE_MS, windowsHide: true, encoding: 'utf8' })
    return /\d+(?:\.\d+){1,3}/.exec(stdout)?.[0] ?? null
  } catch {
    return null
  }
}

/** Puts this program in its place. A later version that is there already stays. */
export async function placeProgram({ program, dataFolder }: Places): Promise<void> {
  if (!isSea()) throw new Problem('not_installable')
  const there = existsSync(program)
  const other = there ? await versionOf(program) : null
  if (!there || !laterThan(readVersions(dataFolder).current ?? '0.0', PROGRAM_VERSION)) rmSync(versionsFolder(dataFolder), { recursive: true, force: true })
  if (process.execPath === program || (other && laterThan(other, PROGRAM_VERSION))) return
  mkdirSync(dirname(program), { recursive: true, mode: 0o755 })
  const draft = `${program}.new`
  copyFileSync(process.execPath, draft)
  if (process.platform !== 'win32') chmodSync(draft, 0o755)
  await replace(draft, program)
}

/** Windows lets go of a program a moment after it ended. */
async function replace(draft: string, program: string): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      return renameSync(draft, program)
    } catch (error) {
      if (tries >= LOCKED_TRIES || process.platform !== 'win32') throw error
      await sleep(LOCKED_WAIT_MS)
    }
  }
}

export function placeShortcut({ program, shortcut }: Places): void {
  if (!shortcut) return
  if (linkTarget(shortcut) === null && existsSync(shortcut)) return
  mkdirSync(dirname(shortcut), { recursive: true, mode: 0o755 })
  rmSync(shortcut, { force: true })
  symlinkSync(program, shortcut)
}

export function removeProgram({ program, shortcut, dataFolder }: Places): void {
  if (shortcut && linkTarget(shortcut) === program) rmSync(shortcut, { force: true })
  rmSync(dirname(program), { recursive: true, force: true })
  rmSync(dataFolder, { recursive: true, force: true })
}

function linkTarget(path: string): string | null {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null
  } catch {
    return null
  }
}
