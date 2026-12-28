import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fchownSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { thisMachine } from './data-folder.ts'
import { system32 } from './windows-system.ts'

const OWNER_ONLY = 0o600
const WINDOWS_SYSTEM = '*S-1-5-18'
const WINDOWS_ADMINISTRATORS = '*S-1-5-32-544'

/** Windows has no owner bits: the folder's list is cut to the system, the administrators and whoever runs this without being one. */
function closeOnWindows(folder: string): void {
  const { administrator, env } = thisMachine()
  const change = (...args: string[]) => void execFileSync(system32('icacls.exe'), [folder, ...args], { stdio: 'ignore', windowsHide: true })
  const readers = [WINDOWS_SYSTEM, WINDOWS_ADMINISTRATORS, ...(administrator || !env.USERNAME ? [] : [`${env.USERDOMAIN ?? '.'}\\${env.USERNAME}`])]
  if (administrator) change('/setowner', WINDOWS_ADMINISTRATORS)
  change('/inheritance:r', ...readers.flatMap((who) => ['/grant:r', `${who}:(OI)(CI)F`]))
}

/** Closed to everybody else from the start. What is there already stays as it is: whether it can be trusted is `trustedDataFolder`'s question. */
export function privateFolder(folder: string): string {
  if (existsSync(folder)) return folder
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') closeOnWindows(folder)
  return folder
}

/** Written whole or not at all, and handed to the folder's owner, who is the service when an administrator writes. That account may have left links here, so none is ever followed. */
export function writePrivateFile(path: string, content: string): void {
  const folder = privateFolder(dirname(path))
  const draft = `${path}.${randomUUID()}.new`
  try {
    const file = openSync(draft, 'wx', OWNER_ONLY)
    try {
      writeFileSync(file, content)
      const { uid, gid } = statSync(folder)
      if (process.getuid?.() === 0) fchownSync(file, uid, gid)
    } finally {
      closeSync(file)
    }
    renameSync(draft, path)
  } catch (error) {
    rmSync(draft, { force: true })
    throw error
  }
}

export function readIfThere(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
