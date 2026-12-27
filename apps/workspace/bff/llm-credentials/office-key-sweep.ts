import 'server-only'
import { withTenant } from '@/lib/db/tenant-context'
import { getWorkOS } from '@/lib/workos/client'
import { resolveOfficeKey } from './office-key'
import { announceModelBalance, announceOfficeKeyProblem, announceOfficeKeysChecked, announceOfficeKeySnapshot } from './office-key-events'
import { officeKeyLimitUsd } from './office-key-limit'
import { bookedOnOurKeysUsd, listOfficeKeys, type HeldOfficeKey } from './office-key-repository'
import { officeKeyRollout } from './office-key-rollout'
import { isOrgOnOwnKey } from './service'
import {
  disableOpenrouterKey,
  limitOpenrouterKey,
  listOpenrouterKeys,
  managesOpenrouterKeys,
  openrouterBalanceUsd,
  type OpenrouterKey,
} from './openrouter-keys'

export interface OfficeKeySweep {
  created: number
  limited: number
  disabled: number
  failed: number
}

type Outcome = 'created' | 'limited' | 'disabled' | 'unchanged'

const SETTLED_AFTER_MS = 10 * 60_000

const utcMonthStart = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))

async function listOfficeIds(): Promise<string[]> {
  const page = await getWorkOS().organizations.listOrganizations({ limit: 100 })
  return (await page.autoPagination()).map((organization) => organization.id)
}

async function officeIsGone(organizationId: string): Promise<boolean> {
  try {
    await getWorkOS().organizations.getOrganization(organizationId)
    return false
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 404) return true
    throw error
  }
}

async function maintain(held: HeldOfficeKey, key: OpenrouterKey | undefined, now: Date): Promise<Outcome> {
  const { organizationId } = held
  if (!key || key.disabled) {
    announceOfficeKeyProblem(organizationId, key ? 'disabled_at_openrouter' : 'gone_at_openrouter')
    return 'unchanged'
  }
  const [limitUsd, onOwnKey] = await Promise.all([officeKeyLimitUsd(organizationId), isOrgOnOwnKey(organizationId)])
  if (!onOwnKey) {
    const month = utcMonthStart(now)
    const ledgerUsd = await bookedOnOurKeysUsd(organizationId, held.createdAt > month ? held.createdAt : month)
    announceOfficeKeySnapshot(organizationId, { limitUsd, openrouterUsd: key.usedThisMonthUsd, ledgerUsd })
  }
  if (key.limitUsd === limitUsd) return 'unchanged'
  await limitOpenrouterKey(key.hash, limitUsd)
  return 'limited'
}

async function retire(held: HeldOfficeKey, key: OpenrouterKey | undefined): Promise<Outcome> {
  if (!key || key.disabled || !(await officeIsGone(held.organizationId))) return 'unchanged'
  await disableOpenrouterKey(key.hash)
  return 'disabled'
}

function reportKeysHeldByNobody(rows: readonly HeldOfficeKey[], keys: ReadonlyMap<string, OpenrouterKey>, now: Date): void {
  const hashes = new Set(rows.map((row) => row.openrouterHash))
  for (const key of keys.values()) {
    const settled = now.getTime() - key.createdAt.getTime() > SETTLED_AFTER_MS
    if (key.office && !key.disabled && !hashes.has(key.hash) && settled) announceOfficeKeyProblem(key.office, 'held_by_nobody')
  }
}

type Step = [organizationId: string, run: () => Promise<Outcome>]

function stepsFor(offices: readonly string[], rows: readonly HeldOfficeKey[], keys: ReadonlyMap<string, OpenrouterKey>, now: Date): Step[] {
  const switchedOn = officeKeyRollout()
  const holds = new Set(rows.map((row) => row.organizationId))
  const known = new Set(offices)
  const missing = offices.filter((id) => switchedOn(id) && !holds.has(id))
  const kept = rows.filter((row) => known.has(row.organizationId))
  const gone = rows.filter((row) => !known.has(row.organizationId) && keys.get(row.openrouterHash)?.disabled === false)
  const wrongDirectory = kept.length === 0 && (offices.length === 0 || gone.length > 1)
  if (wrongDirectory) for (const row of gone) announceOfficeKeyProblem(row.organizationId, 'no_office_known')
  return [
    ...missing.map((id): Step => [id, async () => ((await resolveOfficeKey(id)) ? 'created' : 'unchanged')]),
    ...kept
      .filter((row) => switchedOn(row.organizationId))
      .map((row): Step => [row.organizationId, () => maintain(row, keys.get(row.openrouterHash), now)]),
    ...(wrongDirectory ? [] : gone).map((row): Step => [row.organizationId, () => retire(row, keys.get(row.openrouterHash))]),
  ]
}

async function reportBalance(): Promise<void> {
  try {
    announceModelBalance(await openrouterBalanceUsd())
  } catch (error) {
    console.error('[Office keys] the balance could not be read; only an organization-scoped management key may read it:', error)
  }
}

export async function sweepOfficeKeys(now: Date = new Date()): Promise<OfficeKeySweep> {
  const counts: OfficeKeySweep = { created: 0, limited: 0, disabled: 0, failed: 0 }
  if (!managesOpenrouterKeys()) return counts

  await reportBalance()
  const [offices, rows, keys] = await Promise.all([listOfficeIds(), listOfficeKeys(), listOpenrouterKeys()])
  reportKeysHeldByNobody(rows, keys, now)

  const holds = new Set(rows.map((row) => row.organizationId))
  for (const [organizationId, run] of stepsFor(offices, rows, keys, now)) {
    try {
      const outcome = await withTenant({ organizationId }, run)
      if (outcome !== 'unchanged') counts[outcome] += 1
    } catch (error) {
      counts.failed += 1
      console.error(`[Office keys] could not maintain the key of ${organizationId}:`, error)
      if (holds.has(organizationId)) announceOfficeKeyProblem(organizationId, 'not_maintained')
    }
  }
  announceOfficeKeysChecked()
  return counts
}
