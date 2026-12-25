import 'server-only'
import type { PartyRoleRow, ProjectPartyRow } from '@/lib/db/schema/project-parties'
import type { PartyRole } from './party-vocabulary'
import type { PartyLabelView, SenderPartyView } from './project-parties-wire'
import { loadPartyRows, type PartyRows } from './repository'
import { partyOfSender, type BookParty, type PartyBook } from './resolve'

export function roleOf(party: ProjectPartyRow, roles: readonly PartyRoleRow[]): PartyRole {
  if (party.roleKey) return { key: party.roleKey }
  const custom = roles.find((role) => role.id === party.roleId)
  return { id: party.roleId ?? '', label: custom?.label ?? '' }
}

export function bookOf(rows: PartyRows): PartyBook {
  return {
    parties: rows.parties.map((party) => ({ id: party.id, name: party.name, role: roleOf(party, rows.roles) })),
    rules: rows.rules.map((rule) => ({ partyId: rule.partyId, kind: rule.kind, value: rule.value })),
  }
}

export async function loadPartyBook(organizationId: string, projectId: string): Promise<PartyBook> {
  return bookOf(await loadPartyRows(organizationId, projectId))
}

export const partyLabelView = (party: BookParty): PartyLabelView => ({ id: party.id, name: party.name, role: party.role })

export function senderPartyView(address: string | null | undefined, book: PartyBook): SenderPartyView | null {
  const resolved = partyOfSender(address, book)
  if (resolved.kind === 'none') return null
  if (resolved.kind === 'unknown') return resolved
  return { kind: 'party', party: partyLabelView(resolved.party), via: resolved.via }
}
