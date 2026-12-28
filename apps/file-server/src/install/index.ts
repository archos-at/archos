import { type Managed, PLACES, type Scope, scopeHere } from './places.ts'
import { installOnLinux, removeFromLinux, renewOnLinux } from './linux.ts'
import { refuseAnother, servesHere } from './served.ts'
import { trustedDataFolder } from './trusted-folder.ts'
import { installOnMac, removeFromMac } from './macos.ts'
import { installOnWindows, removeFromWindows } from './windows.ts'

export type { Scope } from './places.ts'
export { asAdministrator, startHidden } from './administrator.ts'
export { supervise } from './supervise.ts'
export { trustedDataFolder } from './trusted-folder.ts'

export interface InstallOptions {
  /** Windows only: the account the service signs in with, `OFFICE\\service`, for folders on another machine. */
  account?: { name: string; password: string }
  scope?: Scope
}

export async function installService({ account, scope = scopeHere() }: InstallOptions = {}): Promise<{ scope: Scope }> {
  const managed: Managed = { places: PLACES(scope), scope, account }
  refuseAnother(managed.places)
  await trustedDataFolder(managed.places.dataFolder)
  if (process.platform === 'win32') await installOnWindows(managed)
  else if (process.platform === 'darwin') await installOnMac(managed)
  else await installOnLinux(managed)
  return { scope }
}

export const refuseAnotherService = (): void => refuseAnother(PLACES(scopeHere()))

/** After other settings: true when the installed service had to be started anew for them. One that serves another data folder is none of this command's business. */
export async function applySettings({ scope = scopeHere() }: { scope?: Scope } = {}): Promise<boolean> {
  const places = PLACES(scope)
  return process.platform === 'linux' && servesHere(places) && renewOnLinux({ places, scope })
}

/** Takes away the service, the program, the settings and the list of texts. The office's own files are never touched. */
export async function uninstallService({ scope = scopeHere() }: { scope?: Scope } = {}): Promise<void> {
  const managed: Managed = { places: PLACES(scope), scope }
  refuseAnother(managed.places)
  if (process.platform === 'win32') await removeFromWindows(managed)
  else if (process.platform === 'darwin') await removeFromMac(managed)
  else await removeFromLinux(managed)
}
