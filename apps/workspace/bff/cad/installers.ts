import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { OfficeComputerView } from './office-wire'
import { CAD_SYSTEMS, type CadInstaller, type CadSystem } from './setup-wire'

const VARIABLES: Readonly<Record<CadSystem, string>> = {
  windows: 'CAD_INSTALLER_WINDOWS_URL',
  macos: 'CAD_INSTALLER_MACOS_URL',
}

const VERSION_IN_FILE_NAME = /\d+(?:\.\d+)+(?=\.\w+$)/
const DOTTED_NUMBERS = /^\d+(?:\.\d+)*$/
const CHECKSUM = /^#sha256=([0-9a-f]{64})$/i

/** The address says all of it: the build puts a file without a certificate into a folder `unsigned`, and `#sha256=…` is its checksum. */
function offerOf(system: CadSystem, env: NodeJS.ProcessEnv): CadInstaller | null {
  const [address = '', hash = ''] = (env[VARIABLES[system]]?.trim() ?? '').split(/(?=#)/)
  if (!URL.canParse(address) || new URL(address).protocol !== 'https:') return null
  const fileName = new URL(address).pathname.split('/').pop() ?? ''
  return {
    system,
    signed: !address.includes('unsigned'),
    fileName,
    address,
    version: VERSION_IN_FILE_NAME.exec(fileName)?.[0] ?? null,
    sha256: CHECKSUM.exec(hash)?.[1].toLowerCase() ?? null,
  }
}

export const listInstallers = (env: NodeJS.ProcessEnv = process.env): CadInstaller[] =>
  CAD_SYSTEMS.flatMap((system) => offerOf(system, env) ?? [])

/** Part by part, a missing part counting as 0, so the build 0.1.0.10 comes after 0.1.0.9 and both after the release 0.1.0. */
function isLaterVersion(version: string, than: string): boolean {
  const [first, second] = [version, than].map((one) => one.split('.').map(Number))
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const difference = (first[index] ?? 0) - (second[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

/** How the version a computer has stands to the one on offer for its system; a version that is not dotted numbers stands nowhere. */
export function versionStanding(platform: string | null, has: string | null, env: NodeJS.ProcessEnv = process.env): Pick<OfficeComputerView, 'newerVersion' | 'knownNewest'> {
  const offered = listInstallers(env).find(({ system }) => system === platform)?.version ?? null
  if (offered === null || has === null || !DOTTED_NUMBERS.test(has)) return { newerVersion: null, knownNewest: false }
  const isNewer = isLaterVersion(offered, has)
  return { newerVersion: isNewer ? offered : null, knownNewest: !isNewer }
}

export function installerAddress(system: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  const known = CAD_SYSTEMS.find((one) => one === system)
  const offered = known ? offerOf(known, env) : null
  if (!offered) throw new NotFoundError('There is no installer for this system.')
  return offered.address
}
