import type { AddressValue } from '@/components/projects/address-field'
import type { IntakeDecision } from '@/lib/project-intake/types'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { ProjectSiteSetBody } from '@/lib/site-resolution/wire'
import { ADDRESS_KEY, COUNTRY_KEY, FEDERAL_STATE_KEY } from './dialog-facts'

const SITE_KEYS: ReadonlySet<string> = new Set([ADDRESS_KEY, COUNTRY_KEY, FEDERAL_STATE_KEY])
const MIN_TYPED_LENGTH = 3

export interface SaveFactsInput {
  projectId: string
  before: { address: string | null }
  address: AddressValue
  decisions: IntakeDecision[]
  siteClient: SiteResolutionClient
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
  onRefresh: () => Promise<void>
}

export function siteBody(address: AddressValue): ProjectSiteSetBody | null {
  const typed = address.text.trim()
  if (address.site && address.site.label === typed)
    return { addressId: address.site.addressId, ...(address.site.unit ? { unit: address.site.unit } : {}) }
  return typed.length >= MIN_TYPED_LENGTH ? { typed } : null
}

export type SaveOutcome = 'saved' | 'partial' | 'failed'

export async function saveFacts({ projectId, before, address, decisions, siteClient, onDecide, onRefresh }: SaveFactsInput): Promise<SaveOutcome> {
  const refresh = () => onRefresh().catch(() => undefined)
  const body = address.site || address.text.trim() !== (before.address ?? '') ? siteBody(address) : null
  let siteWritten = false
  if (body) {
    try {
      siteWritten = (await siteClient.setSite(projectId, body)) !== 'off'
    } catch {
      return 'failed'
    }
  }
  const rest = siteWritten ? decisions.filter((decision) => !SITE_KEYS.has(decision.key)) : decisions
  if (rest.length === 0) {
    if (siteWritten) await refresh()
    return 'saved'
  }
  if (await onDecide(rest).catch(() => false)) return 'saved'
  if (!siteWritten) return 'failed'
  await refresh()
  return 'partial'
}
