import type { CadInstaller, CadSystem } from '@/lib/cad/setup-wire'

export const fileAddress = (system: CadSystem): string => `/api/cad/installer/${system}`

const MACOS_SUPPORT = '"/Library/Application Support/WorkspacePanel"'

/** What an office's IT runs on every machine; the installer asks nothing and learns the workspace's address from it. */
export function silentCommand({ system, fileName }: CadInstaller, origin: string): string {
  if (system === 'windows') return `${fileName} /VERYSILENT /WORKSPACE=${origin}`
  return [
    `sudo mkdir -p ${MACOS_SUPPORT}`,
    `echo ${origin} | sudo tee ${MACOS_SUPPORT}/workspace-address`,
    `sudo installer -pkg ${fileName} -target /`,
  ].join(' && ')
}
