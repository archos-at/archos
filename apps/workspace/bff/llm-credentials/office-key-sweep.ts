import 'server-only'
import { withTenant } from '@/lib/db/tenant-context'
import { getWorkOS } from '@/lib/workos/client'
import { resolveOfficeKey } from './office-key'
import { announceModelBalance, announceOfficeKeyProblem, announceOfficeKeySnapshot } from './office-key-events'
import { officeKeyLimitUsd } from './office-key-limit'
import { bookedOnOurKeysUsd, listOfficeKeys, type HeldOfficeKey } from './office-key-repository'
import { officeKeyRollout } from './office-key-rollout'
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
  const month = utcMonthStart(now)
  const since = held.createdAt > month ? held.createdAt : month
  const [limitUsd, ledgerUsd] = await Promise.all([officeKeyLimitUsd(organizationId), bookedOnOurKeysUsd(organizationId, since)])
  announceOfficeKeySnapshot(organizationId, { limitUsd, openrouterUsd: key.usedThisMonthUsd, ledgerUsd })
  if (key.limitUsd === limitUsd) return 'unchanged'
  await limitOpenrouterKey(key.hash, limitUsd)
  return 'limited'
}

async function retire(held: HeldOfficeKey, key: OpenrouterKey | undefined): Promise<Outcome> {
  if (!key || key.disabled || !(await officeIsGone(held.organizationId))) return 'unchanged'
  await disableOpenrouterKey(key.hash)
  return 'disabled'
}

export async function sweepOfficeKeys(now: Date = new Date()): Promise<OfficeKeySweep> {
  const counts: OfficeKeySweep = { created: 0, limited: 0, disabled: 0, failed: 0 }
  if (!managesOpenrouterKeys()) return counts

  const switchedOn = officeKeyRollout()
  const [offices, rows, keys, balanceUsd] = await Promise.all([listOfficeIds(), listOfficeKeys(), listOpenrouterKeys(), openrouterBalanceUsd()])
  announceModelBalance(balanceUsd)

  const held = new Map(rows.map((row) => [row.organizationId, row]))
  const known = new Set(offices)
  const readsTheRightDirectory = rows.some((row) => known.has(row.organizationId))
  const steps: Array<[organizationId: string, step: () => Promise<Outcome>]> = [
    ...offices.filter((id) => switchedOn(id) && !held.has(id)).map((id): [string, () => Promise<Outcome>] => [
      id,
      async () => ((await resolveOfficeKey(id)) ? 'created' : 'unchanged'),
    ]),
    ...rows.filter((row) => readsTheRightDirectory || known.has(row.organizationId)).map((row): [string, () => Promise<Outcome>] => [
      row.organizationId,
      () => (known.has(row.organizationId) ? maintain(row, keys.get(row.openrouterHash), now) : retire(row, keys.get(row.openrouterHash))),
    ]),
  ]

  for (const [organizationId, step] of steps) {
    try {
      const outcome = await withTenant({ organizationId }, step)
      if (outcome !== 'unchanged') counts[outcome] += 1
    } catch (error) {
      counts.failed += 1
      console.error(`[Office keys] could not maintain the key of ${organizationId}:`, error)
      if (held.has(organizationId)) announceOfficeKeyProblem(organizationId, 'not_maintained')
    }
  }
  return counts
}
