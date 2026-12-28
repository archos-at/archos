import { PROGRAM_VERSION } from '../config/product.ts'
import { readStatus } from '../link/status.ts'
import { laterThan } from '../update/release.ts'

/** The version this server runs, when the program somebody opened is a later one. */
export function olderVersion(dataFolder: string): string | null {
  const version = readStatus(dataFolder)?.version
  return version && laterThan(PROGRAM_VERSION, version) ? version : null
}
