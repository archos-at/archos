import 'server-only'
import type { Locale } from '@/i18n/config'
import { hostedIn } from '@/lib/legal'
import { isZdrApplicableForOrg } from '@/lib/model-config/org-catalog'
import { isZdrOnlyForOrg } from '@/lib/organizations/service'
import type { OfficeFacts } from './setup-wire'

export async function officeFacts(organizationId: string, locale: Locale): Promise<OfficeFacts> {
  const [asked, applies] = await Promise.all([isZdrOnlyForOrg(organizationId), isZdrApplicableForOrg(organizationId)])
  return { storedIn: hostedIn(locale), providersKeepNothing: asked && applies }
}
