import { createHash } from 'node:crypto'
import type { CadRelease } from './release'
import { fileOf, isLaterVersion } from './release'
import type { CadReleaseRules } from './release-rules'
import { CAD_UPDATE_ACCEPTED, DOTTED_VERSION, type CadMachineUpdates, type CadOfficeUpdates, type CadUpdateAnswer } from './update-wire'

const DAY_MS = 24 * 60 * 60 * 1000
const BUCKETS = 100

export interface UpdatingComputer {
  id: string
  platform: string | null
  version: string | null
}

/** Whether a rollout to `share` percent reaches this computer: the same answer for one computer and version every time. */
export function inRollout(computerId: string, version: string, share: number | undefined): boolean {
  if (share === undefined) return true
  return createHash('sha256').update(`${computerId}:${version}`).digest().readUInt32BE(0) % BUCKETS < share
}

export function releasedVersionFor(release: CadRelease | null, rules: CadReleaseRules, platform: string | null): string | null {
  if (release === null || rules.withdrawn.includes(release.manifest.version)) return null
  return release.files.some(({ system }) => system === platform) ? release.manifest.version : null
}

/** The version this computer is to run next: the released one, when the rollout reaches it and it runs an earlier one. */
export function nextVersionFor(release: CadRelease | null, rules: CadReleaseRules, computer: UpdatingComputer): string | null {
  const version = releasedVersionFor(release, rules, computer.platform)
  if (version === null || !inRollout(computer.id, version, rules.shares[version])) return null
  const runs = computer.version
  return runs !== null && DOTTED_VERSION.test(runs) && !isLaterVersion(version, runs) ? null : version
}

export function officeLets(choice: CadOfficeUpdates, version: string, publishedAt: string, now: Date): boolean {
  if (choice.mode === 'automatic') return true
  if (choice.mode === 'delayed') return now.getTime() >= Date.parse(publishedAt) + choice.delayDays * DAY_MS
  return choice.approvedVersion !== null && !isLaterVersion(version, choice.approvedVersion)
}

export interface UpdateAsked {
  release: CadRelease | null
  rules: CadReleaseRules
  choice: CadOfficeUpdates
  computer: UpdatingComputer
  accepts: readonly string[]
  now: Date
}

export function updateAnswer({ release, rules, choice, computer, accepts, now }: UpdateAsked): CadUpdateAnswer | null {
  if (!accepts.includes(CAD_UPDATE_ACCEPTED)) return null
  const next = nextVersionFor(release, rules, computer)
  if (release !== null && next !== null && officeLets(choice, next, release.manifest.publishedAt, now)) {
    const addressOf = (kind: 'connector' | 'installer') => fileOf(release, kind, computer.platform)?.address ?? null
    return { release: release.envelope, connector: addressOf('connector'), installer: addressOf('installer'), withdrawn: rules.withdrawn }
  }
  return rules.withdrawn.length > 0 ? { release: null, connector: null, installer: null, withdrawn: rules.withdrawn } : null
}

/** How a computer that runs an older version comes to the newer one: by itself, through a person the office tells, or not at all, as its IT set. */
export type CadUpdatePath = 'itself' | 'tell' | 'silent'

export function updatePath(choice: CadOfficeUpdates, next: string, accepts: readonly string[], machineUpdates: CadMachineUpdates | null | undefined): CadUpdatePath {
  if (machineUpdates === 'off') return 'silent'
  if (!accepts.includes(CAD_UPDATE_ACCEPTED) || machineUpdates === 'notify') return 'tell'
  const approved = choice.mode !== 'manual' || (choice.approvedVersion !== null && !isLaterVersion(next, choice.approvedVersion))
  return approved ? 'itself' : 'tell'
}
