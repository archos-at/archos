import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { CAD_SYSTEMS, type CadInstaller, type CadSystem } from './setup-wire'

const VARIABLES: Readonly<Record<CadSystem, string>> = {
  windows: 'CAD_INSTALLER_WINDOWS_URL',
  macos: 'CAD_INSTALLER_MACOS_URL',
}

function addressOf(system: CadSystem, env: NodeJS.ProcessEnv): string | null {
  const address = env[VARIABLES[system]]?.trim() ?? ''
  return URL.canParse(address) && new URL(address).protocol === 'https:' ? address : null
}

const VERSION = /\d+\.\d+\.\d+/
const fileNameOf = (address: string): string => new URL(address).pathname.split('/').pop() ?? ''

/** The build puts a file without a certificate into a folder named `unsigned`, so the file itself keeps a plain name. */
export function listInstallers(env: NodeJS.ProcessEnv = process.env): CadInstaller[] {
  return CAD_SYSTEMS.flatMap((system) => {
    const address = addressOf(system, env)
    return address ? [{ system, signed: !address.includes('unsigned'), fileName: fileNameOf(address), address, version: VERSION.exec(address)?.[0] ?? null }] : []
  })
}

/** The version on offer for this system, when it is newer than the one a computer has. */
export function newerVersion(platform: string | null, has: string | null, env: NodeJS.ProcessEnv = process.env): string | null {
  const offered = listInstallers(env).find(({ system }) => system === platform)?.version ?? null
  return offered !== null && has !== null && offered.localeCompare(has, 'en', { numeric: true }) > 0 ? offered : null
}

export function installerAddress(system: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  const known = CAD_SYSTEMS.find((one) => one === system)
  const address = known ? addressOf(known, env) : null
  if (!address) throw new NotFoundError('There is no installer for this system.')
  return address
}
