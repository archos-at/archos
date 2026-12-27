import { z } from 'zod'
import { PARTY_ADDRESS_KINDS, PARTY_NAME_MAX, PARTY_ROLE_KEYS, PARTY_ROLE_LABEL_MAX, type PartyAddressKind, type PartyRole } from './party-vocabulary'

const trimmed = (max: number) => z.string().trim().min(1).max(max)

export const partyRoleInputSchema = z.union([
  z.object({ key: z.enum(PARTY_ROLE_KEYS) }).strict(),
  z.object({ id: z.uuid() }).strict(),
  z.object({ label: trimmed(PARTY_ROLE_LABEL_MAX).describe('A role the office adds to its list; one of the same name is reused.') }).strict(),
])
export type PartyRoleInput = z.infer<typeof partyRoleInputSchema>

export const projectPartyCreateSchema = z
  .object({
    name: trimmed(PARTY_NAME_MAX).describe('The organisation or person, e.g. „IB Keller“.'),
    role: partyRoleInputSchema,
  })
  .strict()
export type ProjectPartyCreateBody = z.infer<typeof projectPartyCreateSchema>

export const projectPartyUpdateSchema = z
  .object({ name: trimmed(PARTY_NAME_MAX).optional(), role: partyRoleInputSchema.optional() })
  .strict()
  .refine((body) => body.name !== undefined || body.role !== undefined, { message: 'Name or role' })
export type ProjectPartyUpdateBody = z.infer<typeof projectPartyUpdateSchema>

export const partyAddressCreateSchema = z
  .object({
    address: z.email().max(320).describe('The sender the answer is about.'),
    scope: z.enum(PARTY_ADDRESS_KINDS).default('address').describe('`domain`: every sender of its domain; refused for a public mail domain.'),
    party: z.union([z.object({ id: z.uuid() }).strict(), projectPartyCreateSchema]).describe('An existing party, or a new one.'),
  })
  .strict()
export type PartyAddressCreateBody = z.infer<typeof partyAddressCreateSchema>
export type PartyAddressCreateInput = z.input<typeof partyAddressCreateSchema>

export interface PartyAddressView {
  id: string
  kind: PartyAddressKind
  value: string
}

export interface ProjectPartyView {
  id: string
  name: string
  role: PartyRole
  addresses: PartyAddressView[]
}

export interface ProjectPartiesView {
  parties: ProjectPartyView[]
  roles: PartyRole[]
  canEdit: boolean
}

export interface PartyLabelView {
  id: string
  name: string
  role: PartyRole
}

export type SenderPartyView =
  | { kind: 'party'; party: PartyLabelView; via: 'address' | 'domain' | 'project_domain' }
  | { kind: 'unknown'; address: string; ruleDomain: string | null }

export interface PartyAddressResultView {
  party: ProjectPartyView
  rule: PartyAddressView
}
