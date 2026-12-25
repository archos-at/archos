import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadInstances, type CadCall, type CadChange } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { findChange } from './change-repository'
import type { CadPlace } from './computer-facts'
import { captureCadStep, noteCadStep, type CadJourney, type CadStep } from './journey'
import type { CadOwner } from './live'

export type CadNotedStep = { [S in CadStep]: [S, CadJourney[S]] }[CadStep]

async function openWith(owner: CadOwner, projectKey: string): Promise<{ deviceId: string; instanceId: string } | null> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .select({ deviceId: cadInstances.deviceId, instanceId: cadInstances.id })
      .from(cadInstances)
      .where(and(eq(cadInstances.organizationId, owner.organizationId), eq(cadInstances.userId, owner.userId), eq(cadInstances.projectKey, projectKey)))
      .orderBy(desc(cadInstances.lastSeenAt))
      .limit(1)
  )
  return row ?? null
}

/** A change is known by its model, so by the computer that has that model open now; a model no computer has open is not noted. */
export async function noteChangeStep<S extends CadStep>(owner: CadOwner, change: Pick<CadChange, 'projectKey'>, step: S, properties: CadJourney[S]): Promise<boolean> {
  const at = await openWith(owner, change.projectKey)
  return at ? noteCadStep(owner, at, step, properties) : false
}

export function stepsOfSettled(change: Pick<CadChange, 'status' | 'revertOf' | 'outcome' | 'changes'>): CadNotedStep[] {
  const { status, outcome } = change
  if (status === 'applying') return []
  if (status === 'applied' && change.revertOf) return [['cad_change_taken_back', { by: 'written' }]]
  if (status === 'applied') {
    return [
      ['cad_change_applied', { rows: change.changes.length, also_changed: outcome?.alsoChanged?.length ?? 0 }],
      ['cad_change_read_back', { confirmed: outcome?.verified ?? 0, unconfirmed: outcome?.unverified ?? 0 }],
    ]
  }
  return [['cad_change_refused', { code: outcome?.error?.code ?? 'internal', changed: status === 'unknown' ? 'unknown' : 'none', card_open: status === 'previewed' }]]
}

export async function noteChangeSettled(owner: CadOwner, call: Pick<CadCall, 'purpose'>, place: CadPlace): Promise<void> {
  if (call.purpose?.use !== 'change') return
  const change = await findChange(owner, call.purpose.projectId, call.purpose.changeId)
  for (const [step, properties] of change ? stepsOfSettled(change) : []) captureCadStep({ owner, ...place }, step, properties)
}
