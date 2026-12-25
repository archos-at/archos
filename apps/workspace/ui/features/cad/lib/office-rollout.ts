import type { Translator } from '@/i18n'
import { CONTACT_EMAIL, PRODUCT_NAME } from '@/lib/brand'
import identity from '@/shared/brand/identity.json'
import { copyRule } from '@/lib/cad/copy-rule'
import { CAD_SYSTEMS, type CadInstaller, type CadSystem } from '@/lib/cad/setup-wire'
import { DOORWAY_PATH, OFFICE_COMPUTERS_PATH, OFFICE_COPIES_PATH } from './office'

export const fileAddress = (system: CadSystem): string => `/api/cad/installer/${system}`

export const systemsWithoutFile = (installers: readonly CadInstaller[]): CadSystem[] =>
  CAD_SYSTEMS.filter((system) => installers.every((installer) => installer.system !== system))

/** A letter ready to send, in the reader's language: the contract is not a file to download. */
export const contractRequestHref = (t: Translator): string =>
  `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t('install.office.mine.mail.subject'))}&body=${encodeURIComponent(t('install.office.mine.mail.body'))}`

const MACOS_SUPPORT = '/Library/Application Support/WorkspacePanel'
const WINDOWS_FOLDER = `%ProgramFiles%\\${PRODUCT_NAME} in Archicad`

export const ONLINE_CHECKS_SCRIPT: Readonly<Record<CadSystem, string>> = { windows: 'set_tapir_online_checks.ps1', macos: 'set_tapir_online_checks.js' }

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

const isPlain = (origin: string): boolean => new URL(origin).protocol === 'http:'
const portOf = (origin: string): string => new URL(origin).port || (isPlain(origin) ? '80' : '443')
const protocolOf = (origin: string): string => (isPlain(origin) ? 'HTTP' : 'HTTPS')

export const removalCommand = (system: CadSystem): string =>
  system === 'windows' ? `"${WINDOWS_FOLDER}\\remove.exe" /VERYSILENT` : `sudo "${MACOS_SUPPORT}/uninstall.sh"`

export const onlineChecksCommand = (system: CadSystem): string =>
  system === 'windows'
    ? `powershell -NoProfile -ExecutionPolicy Bypass -File "${WINDOWS_FOLDER}\\${ONLINE_CHECKS_SCRIPT.windows}"`
    : `osascript -l JavaScript "${MACOS_SUPPORT}/${ONLINE_CHECKS_SCRIPT.macos}"`

const POLICY_DOMAIN = [...identity.domain.split('.').reverse(), 'workspace-panel'].join('.')
export const POLICY_PLACES: Readonly<Record<CadSystem, string>> = { windows: `${WINDOWS_FOLDER}\\policy`, macos: `${MACOS_SUPPORT}/policy/${POLICY_DOMAIN}.mobileconfig` }
export const UPDATES_OFF_COMMAND = `reg add "HKLM\\SOFTWARE\\Policies\\${PRODUCT_NAME}\\WorkspacePanel" /v Updates /t REG_SZ /d off /f`

const downloadHosts = (installers: readonly CadInstaller[], origin: string): string[] =>
  [...new Set(installers.map(({ address }) => new URL(address, origin).origin))].filter((host) => host !== new URL(origin).origin)

export const setApart = (lead: string, ...values: string[]): string => `${[lead, ...values.map((value) => `  ${value}`)].join('\n\n')}\n`

export interface OfficeDecisions {
  copiesModels: boolean
}

/** The whole e-mail to the office's IT: what a technician would otherwise write back to ask. */
export function rolloutText(installers: readonly CadInstaller[], origin: string, t: Translator, { copiesModels }: OfficeDecisions): string {
  const say = (key: string, values?: Record<string, string>): string => t(`install.office.text.${key}`, values)
  const named = (system: CadSystem): string => t(`install.system.${system}`)
  const listed = (lines: string[]): string => lines.map((line) => `- ${line}`).join('\n').trimEnd()
  const checksums = installers.flatMap((one) => (one.sha256 ? [setApart(say('checksum', { system: named(one.system) }), one.sha256, checksumCommand(one))] : []))
  const holdWith = installers.map(({ system }) =>
    system === 'windows'
      ? setApart(say('holdWith.windows', { folder: POLICY_PLACES.windows }), UPDATES_OFF_COMMAND).trimEnd()
      : setApart(say('holdWith.macos', { domain: POLICY_DOMAIN }), POLICY_PLACES.macos).trimEnd()
  )
  const hosts = downloadHosts(installers, origin)
  const downloads = hosts.length > 0 ? [say('downloads', { hosts: hosts.join(', ') })] : []
  const signIn = [say('signIn', { address: `${origin}${OFFICE_COMPUTERS_PATH}` }), ...installers.map(({ system }) => `  ${say(`stored.${system}`)}`)].join('\n')
  return [
    say('title'),
    ...installers.map((one) => setApart(say('file', { system: named(one.system), address: one.address }), silentCommand(one, origin)).trimEnd()),
    ...systemsWithoutFile(installers).map((system) => t(`install.notYet.${system}`)),
    `${say('before')}\n${listed([say('versions'), say('rights'), say('network', { address: origin, port: portOf(origin), protocol: protocolOf(origin) }), ...downloads, t('install.office.its.tapir'), ...installers.filter(({ signed }) => !signed).map(({ system }) => say(`unsigned.${system}`)), ...checksums])}`,
    `${say('after')}\n${listed([...installers.map(({ system }) => say(`result.${system}`)), say('opens', { address: `${origin}${DOORWAY_PATH}` }), say(copiesModels ? 'copies' : 'copiesOff', { address: `${origin}${OFFICE_COPIES_PATH}`, rule: copyRule(t) }), ...installers.map(({ system }) => setApart(say(`tapirChecks.${system}`), onlineChecksCommand(system)).trimEnd())])}`,
    `${say('later')}\n${listed([say('update', { address: `${origin}${OFFICE_COMPUTERS_PATH}` }), say('hold'), ...holdWith, say('reports'), ...installers.map(({ system }) => setApart(say('remove', { system: named(system) }), removalCommand(system))), signIn])}`,
    say('questions', { email: CONTACT_EMAIL }),
  ].join('\n\n')
}

export function unbrokenParts(installers: readonly CadInstaller[], origin: string): string[] {
  return [
    ...installers.flatMap((one) => [one.address, silentCommand(one, origin), checksumCommand(one), removalCommand(one.system), onlineChecksCommand(one.system), ...(one.sha256 ? [one.sha256] : [])]),
    ...[DOORWAY_PATH, OFFICE_COMPUTERS_PATH, OFFICE_COPIES_PATH].map((path) => `${origin}${path}`),
    origin,
    ...downloadHosts(installers, origin),
    UPDATES_OFF_COMMAND,
    ...installers.map(({ system }) => POLICY_PLACES[system]),
    CONTACT_EMAIL,
  ]
}
