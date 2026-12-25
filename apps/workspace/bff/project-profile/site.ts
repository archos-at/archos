import { isValidCountryToken, isValidFederalStateToken } from './intake-conditions'
import type { ProjectProfile } from './types'

export type SiteCountry = string | null

function stringValue(entry: { value: unknown } | undefined): string | null {
  return typeof entry?.value === 'string' && entry.value.trim() ? entry.value.trim().toLowerCase() : null
}

function countryOf(country: string | null, federalState: string | null): SiteCountry {
  if (country && (isValidCountryToken(country) || /^[a-z]{2}$/.test(country))) return country
  if (federalState === 'outside_austria') return 'other'
  return federalState && isValidFederalStateToken(federalState) ? 'at' : null
}

export function siteCountry(profile: Pick<ProjectProfile, 'facts' | 'assumptions'>): SiteCountry {
  const confirmed = countryOf(stringValue(profile.facts.country), stringValue(profile.facts.federal_state))
  if (confirmed) return confirmed
  return countryOf(stringValue(profile.assumptions.country), stringValue(profile.assumptions.federal_state))
}

const SITE_KEYS = ['site_territory', 'federal_state', 'country'] as const

type SiteEntries = { facts?: Readonly<Record<string, unknown>>; assumptions?: Readonly<Record<string, unknown>> }

export function profileNamesSite(profile: SiteEntries | null | undefined): boolean {
  return SITE_KEYS.some((key) => profile?.facts?.[key] !== undefined || profile?.assumptions?.[key] !== undefined)
}

export function isOfficeDefault(entry: { source?: unknown; evidence?: unknown } | undefined): boolean {
  if (entry?.source !== 'onboarding_default') return false
  return !Array.isArray(entry.evidence) || entry.evidence.length === 0
}
