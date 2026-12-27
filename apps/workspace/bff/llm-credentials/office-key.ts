import 'server-only'
import { randomUUID } from 'node:crypto'
import { NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import { getWorkOS } from '@/lib/workos/client'
import type { OfficeModelKey } from '@/lib/db/schema/office-model-keys'
import { getOfficeKey, insertOfficeKeyIfNone } from './office-key-repository'
import { announceOfficeKeyProblem } from './office-key-events'
import { officeKeyLimitUsd } from './office-key-limit'
import { officeKeyRollout } from './office-key-rollout'
import { createOpenrouterKey, deleteOpenrouterKey } from './openrouter-keys'
import { deleteSecret, keyFingerprint, revealSecret, storeSecret, type StoredSecretRef } from './secret-store'

const FAILURE_REMEMBERED_MS = 30_000

export interface ServedOfficeKey {
  apiKey: string
  keyFingerprint: string
}

const creating = new Map<string, Promise<ServedOfficeKey>>()
const failedUntil = new Map<string, number>()

async function revealed(row: OfficeModelKey): Promise<ServedOfficeKey> {
  try {
    return { apiKey: await revealSecret(row), keyFingerprint: row.keyFingerprint }
  } catch (error) {
    console.error(`[Office keys] secret reveal failed for org ${row.organizationId}:`, error)
    announceOfficeKeyProblem(row.organizationId, 'unreadable')
    throw new ServiceUnavailableError('The model key held for the organization could not be read')
  }
}

async function requireOrganization(organizationId: string): Promise<void> {
  try {
    await getWorkOS().organizations.getOrganization(organizationId)
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 404) {
      throw new NotFoundError('Organization not found')
    }
    throw new ServiceUnavailableError('The organization could not be checked before its model key was created')
  }
}

async function discard(organizationId: string, id: string, hash: string, secret: StoredSecretRef | null): Promise<void> {
  if (secret) await deleteSecret({ id, organizationId, ...secret })
  await deleteOpenrouterKey(hash).catch((error: unknown) => {
    console.error(`[Office keys] spare OpenRouter key ${hash} is still alive; delete it at OpenRouter:`, error)
  })
}

async function created(organizationId: string): Promise<ServedOfficeKey> {
  await requireOrganization(organizationId)
  const { apiKey, hash } = await createOpenrouterKey(organizationId, await officeKeyLimitUsd(organizationId))
  const id = randomUUID()
  const fingerprint = keyFingerprint(apiKey)
  let secret: StoredSecretRef | null = null
  let kept: boolean
  try {
    secret = await storeSecret(organizationId, id, apiKey)
    kept = await insertOfficeKeyIfNone({ organizationId, id, openrouterHash: hash, keyFingerprint: fingerprint, ...secret })
  } catch (error) {
    const stored = await getOfficeKey(organizationId)
    if (stored?.id === id) return { apiKey, keyFingerprint: fingerprint }
    await discard(organizationId, id, hash, secret)
    throw error
  }
  if (kept) return { apiKey, keyFingerprint: fingerprint }

  await discard(organizationId, id, hash, secret)
  const winner = await getOfficeKey(organizationId)
  if (!winner) throw new ServiceUnavailableError('The model key of the organization vanished while it was created')
  return revealed(winner)
}

/** Null only for an office not switched to a key of its own; a key that cannot be served is an error, never null. */
export async function resolveOfficeKey(organizationId: string): Promise<ServedOfficeKey | null> {
  if (!officeKeyRollout()(organizationId)) return null
  const row = await getOfficeKey(organizationId)
  if (row) return revealed(row)

  const pending = creating.get(organizationId)
  if (pending) return pending
  if ((failedUntil.get(organizationId) ?? 0) > Date.now()) {
    throw new ServiceUnavailableError('The model key of the organization could not be created; trying again shortly')
  }
  failedUntil.delete(organizationId)
  const creation = created(organizationId)
    .catch((error: unknown) => {
      announceOfficeKeyProblem(organizationId, 'not_created')
      failedUntil.set(organizationId, Date.now() + FAILURE_REMEMBERED_MS)
      throw error
    })
    .finally(() => creating.delete(organizationId))
  creating.set(organizationId, creation)
  return creation
}
