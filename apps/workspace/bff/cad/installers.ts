import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import { currentOffer } from './release-offer'
import { CAD_SYSTEMS, type CadInstaller } from './setup-wire'

export const listInstallers = async (env: NodeJS.ProcessEnv = process.env): Promise<CadInstaller[]> => (await currentOffer(env)).installers

export async function installerAddress(system: string | undefined, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const known = CAD_SYSTEMS.find((one) => one === system)
  const offered = known ? (await listInstallers(env)).find((one) => one.system === known) : undefined
  if (!offered) throw new NotFoundError('There is no installer for this system.')
  return offered.address
}
