import 'server-only'
import { isLocale, type Locale } from '@/i18n/config'
import { findOrganization } from '@/lib/organizations/repository'
import { findUserPreferences } from './repository'

export const UNSET_OFFICE_LOCALE: Locale = 'de'

export async function personLocale(person: { userId: string; organizationId: string }): Promise<Locale> {
  const preferences = await findUserPreferences(person.userId, person.organizationId).catch(() => null)
  if (isLocale(preferences?.locale)) return preferences.locale
  const organization = await findOrganization(person.organizationId).catch(() => null)
  return isLocale(organization?.defaultLocale) ? organization.defaultLocale : UNSET_OFFICE_LOCALE
}
