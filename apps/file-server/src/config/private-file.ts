import { execFileSync } from 'node:child_process'
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const OWNER_ONLY = 0o600
const WINDOWS_SYSTEM = '*S-1-5-18'
const WINDOWS_ADMINISTRATORS = '*S-1-5-32-544'

/** Windows has no owner bits: the folder's list is cut to the system, the administrators and whoever runs this. */
function closeOnWindows(folder: string): void {
  const everythingBelow = '(OI)(CI)F'
  const person = `${process.env.USERDOMAIN ?? '.'}\\${process.env.USERNAME ?? ''}`
  const readers = [WINDOWS_SYSTEM, WINDOWS_ADMINISTRATORS, ...(process.env.USERNAME ? [person] : [])]
  execFileSync('icacls', [folder, '/inheritance:r', ...readers.flatMap((who) => ['/grant:r', `${who}:${everythingBelow}`])], { stdio: 'ignore', windowsHide: true })
}

export function privateFolder(folder: string): string {
  if (existsSync(folder)) return folder
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') closeOnWindows(folder)
  return folder
}

/** Written whole or not at all, and handed to the folder's owner, who is the service when an administrator writes. */
export function writePrivateFile(path: string, content: string): void {
  const folder = privateFolder(dirname(path))
  const draft = `${path}.${process.pid}.new`
  try {
    writeFileSync(draft, content, { mode: OWNER_ONLY })
    if (process.platform !== 'win32') {
      chmodSync(draft, OWNER_ONLY)
      const { uid, gid } = statSync(folder)
      if (process.getuid?.() === 0 && uid !== 0) chownSync(draft, uid, gid)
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
