import type { Locale } from '@/i18n/config'

export const PARTY_ROLE_KEYS = [
  'client',
  'structural',
  'checking_engineer',
  'building_services',
  'building_physics_fire',
  'surveying',
  'authority',
  'contractor',
  'internal',
] as const
export type PartyRoleKey = (typeof PARTY_ROLE_KEYS)[number]

export const PARTY_ADDRESS_KINDS = ['address', 'domain'] as const
export type PartyAddressKind = (typeof PARTY_ADDRESS_KINDS)[number]

export const PARTY_NAME_MAX = 120
export const PARTY_ROLE_LABEL_MAX = 60
export const PROJECT_PARTIES_LIMIT = 200
export const PROJECT_PARTY_ADDRESSES_LIMIT = 2000
export const PARTY_ROLES_LIMIT = 500

interface RoleWords {
  label: string
  short: string
}

export const PARTY_ROLE_WORDS: Record<PartyRoleKey, Record<Locale, RoleWords>> = {
  client: { de: { label: 'Bauherr', short: 'Bauherr' }, en: { label: 'Client', short: 'Client' } },
  structural: { de: { label: 'Tragwerksplanung', short: 'Statik' }, en: { label: 'Structural engineering', short: 'Structure' } },
  checking_engineer: { de: { label: 'Prüfingenieur', short: 'Prüfung' }, en: { label: 'Checking engineer', short: 'Checking' } },
  building_services: { de: { label: 'TGA', short: 'TGA' }, en: { label: 'Building services', short: 'Services' } },
  building_physics_fire: {
    de: { label: 'Bauphysik/Brandschutz', short: 'Bauphysik' },
    en: { label: 'Building physics/fire safety', short: 'Physics' },
  },
  surveying: { de: { label: 'Vermessung', short: 'Vermessung' }, en: { label: 'Surveying', short: 'Survey' } },
  authority: { de: { label: 'Behörde', short: 'Behörde' }, en: { label: 'Authority', short: 'Authority' } },
  contractor: { de: { label: 'Ausführende Firma', short: 'Firma' }, en: { label: 'Contractor', short: 'Contractor' } },
  internal: { de: { label: 'Intern', short: 'Intern' }, en: { label: 'Internal', short: 'Internal' } },
}

export type PartyRole = { key: PartyRoleKey } | { id: string; label: string }

export function roleWords(role: PartyRole, locale: Locale): RoleWords {
  if ('key' in role) return PARTY_ROLE_WORDS[role.key][locale]
  return { label: role.label, short: role.label }
}

export function partyLabel(party: { name: string; role: PartyRole }, locale: Locale): string {
  return `${roleWords(party.role, locale).label} · ${party.name}`
}
