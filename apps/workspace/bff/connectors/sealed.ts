import 'server-only'
import { activeSecretBackend, decryptLocal, encryptLocal } from '@/lib/llm-credentials/secret-store'
import { getWorkOS } from '@/lib/workos/client'

const VAULT = 'vault:'
const LOCAL = 'local:'

const boundTo = (organizationId: string, holder: string): string => `${organizationId}:${holder}`

/** Ciphertext that opens only for the organization and the holder it was sealed for. */
export async function seal(organizationId: string, holder: string, plain: string): Promise<string> {
  if (activeSecretBackend() === 'workos-vault') {
    return VAULT + (await getWorkOS().vault.encrypt(plain, { organizationId }, boundTo(organizationId, holder)))
  }
  return LOCAL + encryptLocal(organizationId, holder, plain)
}

export async function unseal(organizationId: string, holder: string, sealed: string): Promise<string> {
  if (sealed.startsWith(VAULT)) {
    return getWorkOS().vault.decrypt(sealed.slice(VAULT.length), boundTo(organizationId, holder))
  }
  if (sealed.startsWith(LOCAL)) return decryptLocal(organizationId, holder, sealed.slice(LOCAL.length))
  throw new Error('Unknown seal')
}
