import type { Translator } from '@/i18n'
import { PRODUCT_NAME } from '@/lib/brand'
import type { CadInstaller, CadSystem } from '@/lib/cad/setup-wire'
import { OFFICE_COPIES_PATH } from './office'

export const fileAddress = (system: CadSystem): string => `/api/cad/installer/${system}`

const MACOS_SUPPORT = '/Library/Application Support/WorkspacePanel'

/** What an office's IT runs on every machine; the installer asks nothing and learns the workspace's address from it. */
export function silentCommand({ system, fileName }: CadInstaller, origin: string): string {
  if (system === 'windows') return `${fileName} /VERYSILENT /WORKSPACE=${origin}`
  return [
    `sudo mkdir -p "${MACOS_SUPPORT}"`,
    `echo ${origin} | sudo tee "${MACOS_SUPPORT}/workspace-address"`,
    `sudo installer -pkg ${fileName} -target /`,
  ].join(' && ')
}

export const checksumCommand = ({ system, fileName }: CadInstaller): string =>
  system === 'windows' ? `certutil -hashfile ${fileName} SHA256` : `shasum -a 256 ${fileName}`

export const removalCommand = (system: CadSystem): string =>
  system === 'windows' ? `"%ProgramFiles%\\${PRODUCT_NAME} in Archicad\\remove.exe" /VERYSILENT` : `sudo "${MACOS_SUPPORT}/uninstall.sh"`

/** The whole e-mail to the office's IT: what a technician would otherwise write back to ask. */
export function rolloutText(installers: readonly CadInstaller[], origin: string, t: Translator): string {
  const say = (key: string, values?: Record<string, string>): string => t(`install.office.text.${key}`, values)
  const named = (system: CadSystem): string => t(`install.system.${system}`)
  const listed = (lines: string[]): string => lines.map((line) => `- ${line}`).join('\n')
  const checksums = installers.flatMap((one) => (one.sha256 ? [`${say('checksum', { system: named(one.system) })}\n  ${one.sha256}\n  ${checksumCommand(one)}`] : []))
  return [
    say('title'),
    ...installers.map((one) => `${say('file', { system: named(one.system), address: one.address })}\n${silentCommand(one, origin)}`),
    `${say('before')}\n${listed([say('versions'), say('rights'), ...installers.filter(({ signed }) => !signed).map(({ system }) => say(`unsigned.${system}`)), ...checksums])}`,
    `${say('after')}\n${listed([...installers.map(({ system }) => say(`result.${system}`)), say('opens'), say('copies', { address: `${origin}${OFFICE_COPIES_PATH}` })])}`,
    `${say('later')}\n${listed([say('update'), ...installers.map(({ system }) => `${say('remove', { system: named(system) })}\n  ${removalCommand(system)}`)])}`,
  ].join('\n\n')
}
