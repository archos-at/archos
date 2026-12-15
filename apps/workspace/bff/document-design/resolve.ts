import 'server-only'
import { findOrganization } from '@/lib/organizations/repository'
import { HOME_COUNTRY_LOCALES, homeCountrySchema } from '@/lib/organizations/home-country'
import {
  localised,
  readDesignFolder,
  served,
  type DesignFolder,
  type LocalisedDesignSystem,
  type ServedDesignSystem,
} from './folder'
import { PLATFORM_DEFAULT_DIR } from './platform-default'
import { PLATFORM_DEFAULT_ID } from './design-system-wire'
import { officeDesignSystem, projectDesignSystem, storedDesignSystemById } from './stored'

export interface DesignSystemScope {
  readonly organizationId: string
  readonly projectId: string | null
}

export type DesignSystemLookup = (scope: DesignSystemScope) => Promise<DesignFolder | null>

export type DesignSystemById = (organizationId: string, id: string) => Promise<DesignFolder | null>

export const PROJECT_THEN_ORGANIZATION: readonly DesignSystemLookup[] = [
  projectDesignSystem,
  officeDesignSystem,
]

export const OFFICE_SYSTEMS_BY_ID: readonly DesignSystemById[] = [storedDesignSystemById]

const UNPLACED_LOCALE = HOME_COUNTRY_LOCALES.AT

let platformDefault: Promise<DesignFolder> | null = null

export function platformDesignSystem(): Promise<DesignFolder> {
  platformDefault ??= readDesignFolder(PLATFORM_DEFAULT_DIR, PLATFORM_DEFAULT_ID).catch(
    (error: unknown) => {
      platformDefault = null
      throw error
    }
  )
  return platformDefault
}

export async function organizationLocale(organizationId: string): Promise<string> {
  const country = homeCountrySchema.safeParse((await findOrganization(organizationId))?.homeCountry)
  return country.success ? HOME_COUNTRY_LOCALES[country.data] : UNPLACED_LOCALE
}

export async function resolveLocalisedDesignSystem(
  scope: DesignSystemScope,
  narrower: readonly DesignSystemLookup[] = PROJECT_THEN_ORGANIZATION
): Promise<LocalisedDesignSystem> {
  let folder: DesignFolder | null = null
  for (const lookup of narrower) {
    folder = await lookup(scope)
    if (folder) break
  }
  return localised(
    folder ?? (await platformDesignSystem()),
    await organizationLocale(scope.organizationId)
  )
}

export async function resolveDesignSystem(
  scope: DesignSystemScope,
  narrower: readonly DesignSystemLookup[] = PROJECT_THEN_ORGANIZATION
): Promise<ServedDesignSystem> {
  return served(await resolveLocalisedDesignSystem(scope, narrower))
}

export async function findDesignSystem(
  organizationId: string,
  id: string,
  byId: readonly DesignSystemById[] = OFFICE_SYSTEMS_BY_ID
): Promise<LocalisedDesignSystem | null> {
  let folder: DesignFolder | null = id === PLATFORM_DEFAULT_ID ? await platformDesignSystem() : null
  for (const lookup of byId) {
    if (folder) break
    folder = await lookup(organizationId, id)
  }
  return folder ? localised(folder, await organizationLocale(organizationId)) : null
}
