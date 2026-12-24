import 'server-only'
import type { Locale } from '@/i18n/config'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageModels } from '@/lib/authz/organizations'
import { hostedIn } from '@/lib/legal'
import { officeModels } from '@/lib/model-config/office-models'
import { providerKeeping } from '@/lib/model-config/provider-keeping'
import { zdrStandingOf } from '@/lib/model-config/zdr-standing'
import { isZdrOnlyForOrg } from '@/lib/organizations/service'
import type { OfficeFacts } from './setup-wire'

type Caller = Pick<AuthorizedSession, 'organizationId' | 'role' | 'permissions'>

export async function officeFacts(caller: Caller, locale: Locale): Promise<OfficeFacts> {
  const { organizationId } = caller
  const [standing, models] = await Promise.all([
    isZdrOnlyForOrg(organizationId).then((zdrOnly) => zdrStandingOf(organizationId, zdrOnly)),
    canManageModels(caller) ? officeModels(organizationId) : null,
  ])
  return { storedIn: hostedIn(locale), keeping: providerKeeping(standing), models }
}
