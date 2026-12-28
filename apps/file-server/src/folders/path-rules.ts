// Derived from path-validation.ts and path-utils.ts of @modelcontextprotocol/server-filesystem 2.6.0
// (see LICENSE and NOTICE). Changed: reduced to the checks this program needs, and one rule for
// "lies inside" that is asked of real paths only.
import path from 'node:path'

const onWindows = (): boolean => path.sep === '\\'

const WINDOWS_DRIVE_PREFIX = /^(?:\\\\[?.]\\)?[A-Za-z]:/
const WINDOWS_UNC_ROOT = /^(?:\\\\[?.]\\UNC\\|\\\\(?![?.]\\))[^\\/]+[\\/][^\\/]+/i
const WINDOWS_DEVICE_NAME = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]) *(?:\..*)?$/is
const REPLACEMENT_CHARACTER = '\uFFFD'

/** On NTFS a colon behind the drive letter names data hidden inside a file. */
export function namesAlternateDataStream(absolute: string): boolean {
  if (!onWindows()) return false
  const drive = WINDOWS_DRIVE_PREFIX.exec(absolute)
  return (drive ? absolute.slice(drive[0].length) : absolute).includes(':')
}

const windowsNames = (absolute: string): string[] =>
  absolute
    .replace(WINDOWS_UNC_ROOT, '')
    .split(/[\\/]/)
    .filter((part) => part !== '' && part !== '.' && part !== '..')

/** `NUL.txt` opens a device in every directory. */
export const isWindowsDeviceName = (name: string): boolean => WINDOWS_DEVICE_NAME.test(name)

export const namesWindowsDevice = (absolute: string): boolean => onWindows() && windowsNames(absolute).some(isWindowsDeviceName)

/** Windows drops a trailing dot or space, so the name would mean another file. */
export const hasTrailingDotOrSpace = (absolute: string): boolean => onWindows() && windowsNames(absolute).some((part) => /[. ]$/.test(part))

/** A name with U+FFFD may stand for other bytes on the disk, so it cannot be opened safely. */
export const isRepresentablePath = (candidate: string): boolean => !candidate.includes(REPLACEMENT_CHARACTER) && candidate.isWellFormed()

export const namesOneFile = (absolute: string): boolean =>
  !absolute.includes('\0') && isRepresentablePath(absolute) && !namesAlternateDataStream(absolute) && !namesWindowsDevice(absolute) && !hasTrailingDotOrSpace(absolute)

/** Whether `real` is `directory` or lies below it. Both are real paths: every link is resolved before this is asked. */
export function liesInside(real: string, directory: string): boolean {
  if (real === directory) return true
  const boundary = directory.endsWith(path.sep) ? directory : directory + path.sep
  return real.startsWith(boundary)
}
