import 'server-only'
import { findOrganization } from '@/lib/organizations/repository'
import { HOME_COUNTRY_LOCALES, homeCountrySchema } from '@/lib/organizations/home-country'
import { readDesignFolder, servedWithLocale, type DesignFolder, type ServedDesignSystem } from './folder'
import { PLATFORM_DEFAULT_DIR } from './platform-default'

export interface DesignSystemScope {
  readonly organizationId: string
  readonly projectId: string | null
}

export type DesignSystemLookup = (scope: DesignSystemScope) => Promise<DesignFolder | null>

export const PROJECT_THEN_ORGANIZATION: readonly DesignSystemLookup[] = []

const UNPLACED_LOCALE = HOME_COUNTRY_LOCALES.AT

let platformDefault: Promise<DesignFolder> | null = null

function platformDesignSystem(): Promise<DesignFolder> {
  platformDefault ??= readDesignFolder(PLATFORM_DEFAULT_DIR).catch((error: unknown) => {
    platformDefault = null
    throw error
  })
  return platformDefault
}

export async function organizationLocale(organizationId: string): Promise<string> {
  const country = homeCountrySchema.safeParse((await findOrganization(organizationId))?.homeCountry)
  return country.success ? HOME_COUNTRY_LOCALES[country.data] : UNPLACED_LOCALE
}

export async function resolveDesignSystem(
  scope: DesignSystemScope,
  narrower: readonly DesignSystemLookup[] = PROJECT_THEN_ORGANIZATION,
): Promise<ServedDesignSystem> {
  let folder: DesignFolder | null = null
  for (const lookup of narrower) {
    folder = await lookup(scope)
    if (folder) break
  }
  return servedWithLocale(folder ?? (await platformDesignSystem()), await organizationLocale(scope.organizationId))
}
