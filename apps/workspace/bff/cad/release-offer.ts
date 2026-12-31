import 'server-only'
import type { CadDevice } from '@/lib/db/schema/cad'
import { isLaterVersion } from '@/lib/signed-release/versions'
import { AT_ONCE, officeUpdates } from './office-updates'
import type { CadNewerArrives, OfficeComputerView } from './office-wire'
import { currentRelease, fileOf, type CadRelease } from './release'
import { NO_RULES, releaseRules, type CadReleaseRules } from './release-rules'
import { CAD_SYSTEMS, type CadInstaller, type CadSystem } from './setup-wire'
import { inRollout, officeLets, releasedVersionFor, updateAnswer, updatePath, type CadUpdatePath } from './update-offer'
import { choiceFor, officeSaidYesTo, versionRun, type CadMachineUpdates, type CadOfficeUpdates, type CadUpdateAnswer } from './update-wire'

const DAY_MS = 24 * 60 * 60 * 1000

const VARIABLES: Readonly<Record<CadSystem, string>> = {
  windows: 'CAD_INSTALLER_WINDOWS_URL',
  macos: 'CAD_INSTALLER_MACOS_URL',
}

const VERSION_IN_FILE_NAME = /\d+(?:\.\d+)+(?=\.\w+$)/
const DOTTED_NUMBERS = /^\d+(?:\.\d+)*$/
const CHECKSUM = /^#sha256=([0-9a-f]{64})$/i

/** The address says all of it: the build puts a file without a certificate into a folder `unsigned`, and `#sha256=…` is its checksum. */
function addressedInstaller(system: CadSystem, env: NodeJS.ProcessEnv): CadInstaller | null {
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

const releasedInstallers = (release: CadRelease): CadInstaller[] =>
  CAD_SYSTEMS.flatMap((system) => {
    const file = fileOf(release, 'installer', system)
    if (!file) return []
    return [{ system, signed: !file.file.includes('unsigned'), fileName: file.file, address: file.address, version: release.manifest.version, sha256: file.sha256 }]
  })

/** What the office hands out and which version its computers should run: the signed release where one is set and not taken back, the installers' addresses otherwise. */
export interface CadOffer {
  installers: CadInstaller[]
  release: CadRelease | null
  rules: CadReleaseRules
}

export async function currentOffer(env: NodeJS.ProcessEnv = process.env): Promise<CadOffer> {
  const release = await currentRelease({ env })
  const rules = release ? await releaseRules() : NO_RULES
  if (release && !rules.withdrawn.includes(release.manifest.version)) return { installers: releasedInstallers(release), release, rules }
  return { installers: CAD_SYSTEMS.flatMap((system) => addressedInstaller(system, env) ?? []), release: null, rules }
}

/** How the version a computer has stands to the one it should run; a version that is not dotted numbers stands nowhere. A newer one held back from it by a rollout is not named; one it runs past, a preview build, is. */
export function versionStanding(
  offer: CadOffer,
  computer: Pick<CadDevice, 'id' | 'platform'>,
  has: string | null
): Pick<OfficeComputerView, 'newerVersion' | 'knownNewest' | 'previewAfter'> {
  const offered = offer.release
    ? releasedVersionFor(offer.release, offer.rules, computer.platform)
    : (offer.installers.find(({ system }) => system === computer.platform)?.version ?? null)
  if (offered === null || has === null || !DOTTED_NUMBERS.test(has)) return { newerVersion: null, knownNewest: false, previewAfter: null }
  const isNewer = isLaterVersion(offered, has)
  const reaches = offer.release === null || inRollout(computer.id, offered, offer.rules.shares[offered])
  return { newerVersion: isNewer && reaches ? offered : null, knownNewest: !isNewer, previewAfter: isLaterVersion(has, offered) ? offered : null }
}

export function newerArrival(
  release: CadRelease | null,
  choice: CadOfficeUpdates,
  newer: string | null,
  updatesBy: CadMachineUpdates | null,
  now: Date
): CadNewerArrives | null {
  if (newer === null) return null
  if (updatesBy === 'off') return { by: 'off' }
  if (release === null || updatesBy !== 'automatic') return { by: 'installer' }
  if (!officeSaidYesTo(choice, newer)) return { by: 'office' }
  const { publishedAt } = release.manifest
  if (choice.mode === 'delayed' && !officeLets(choice, newer, publishedAt, now)) {
    return { by: 'later', from: new Date(Date.parse(publishedAt) + choice.delayDays * DAY_MS).toISOString() }
  }
  return { by: 'itself' }
}

export interface UpdateReport {
  connectorVersion: string
  accepts: readonly string[]
  machineUpdates?: CadMachineUpdates | null
  addonVersion?: string | null
}

export interface UpdateStanding {
  offer: CadOffer
  answer: CadUpdateAnswer | null
  path: CadUpdatePath
  runs: string
}

export async function updateStanding(device: Pick<CadDevice, 'id' | 'organizationId' | 'platform'>, report: UpdateReport, now = new Date()): Promise<UpdateStanding> {
  const offer = await currentOffer()
  const runs = versionRun(report.connectorVersion, report.addonVersion)
  const { newerVersion } = versionStanding(offer, device, runs)
  const choice = offer.release && newerVersion ? choiceFor(await officeUpdates(device.organizationId), device.id) : AT_ONCE
  const computer = { id: device.id, platform: device.platform, version: runs }
  const answer = updateAnswer({ release: offer.release, rules: offer.rules, choice, computer, accepts: report.accepts, now })
  if (report.machineUpdates === 'off') return { offer, answer, path: 'silent', runs }
  const path = offer.release && newerVersion ? updatePath(choice, newerVersion, report.accepts, report.machineUpdates) : 'tell'
  return { offer, answer, path, runs }
}
