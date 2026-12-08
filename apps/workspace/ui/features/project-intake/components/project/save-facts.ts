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
  if (address.site && address.site.label === typed) return { addressId: address.site.addressId }
  return typed.length >= MIN_TYPED_LENGTH ? { typed } : null
}

export async function saveFacts({ projectId, before, address, decisions, siteClient, onDecide, onRefresh }: SaveFactsInput): Promise<boolean> {
  const body = address.site || address.text.trim() !== (before.address ?? '') ? siteBody(address) : null
  let rest = decisions
  if (body) {
    try {
      if ((await siteClient.setSite(projectId, body)) !== 'off') rest = decisions.filter((decision) => !SITE_KEYS.has(decision.key))
    } catch {
      return false
    }
  }
  if (rest.length > 0) return onDecide(rest)
  if (rest !== decisions) await onRefresh()
  return true
}
