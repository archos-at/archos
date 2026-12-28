import { type Managed, PLACES, type Scope, scopeHere } from './places.ts'
import { type ServiceStatus, statusOf } from './status.ts'
import { installOnLinux, removeFromLinux } from './linux.ts'
import { trustedDataFolder } from './trusted-folder.ts'
import { installOnMac, removeFromMac } from './macos.ts'
import { installOnWindows, removeFromWindows } from './windows.ts'

export type { Scope, ServiceState } from './places.ts'
export type { ServiceStatus } from './status.ts'
export { asAdministrator } from './administrator.ts'
export { supervise } from './supervise.ts'
export { trustedDataFolder } from './trusted-folder.ts'

export interface InstallOptions {
  /** Windows only: the account the service signs in with, `OFFICE\\service`, for folders on another machine. */
  account?: { name: string; password: string }
  scope?: Scope
}

/** Doing it again brings an installed service to this version and to the folders in the settings. */
export async function installService({ account, scope = scopeHere() }: InstallOptions = {}): Promise<ServiceStatus> {
  const managed: Managed = { places: PLACES(scope), scope, account }
  await trustedDataFolder(managed.places.dataFolder)
  if (process.platform === 'win32') await installOnWindows(managed)
  else if (process.platform === 'darwin') await installOnMac(managed)
  else await installOnLinux(managed)
  return statusOf(scope)
}

/** Takes away the service, the program, the settings and the list of texts. The office's own files are never touched. */
export async function uninstallService({ scope = scopeHere() }: { scope?: Scope } = {}): Promise<void> {
  const managed: Managed = { places: PLACES(scope), scope }
  if (process.platform === 'win32') await removeFromWindows(managed)
  else if (process.platform === 'darwin') await removeFromMac(managed)
  else await removeFromLinux(managed)
}

export const serviceStatus = ({ scope = scopeHere() }: { scope?: Scope } = {}): Promise<ServiceStatus> => statusOf(scope)
