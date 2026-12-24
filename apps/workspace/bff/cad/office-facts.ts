import 'server-only'
import type { Locale } from '@/i18n/config'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageModels } from '@/lib/authz/organizations'
import { hostedIn } from '@/lib/legal'
import { modelName } from '@/lib/model-config/model-makers'
import { officeModels } from '@/lib/model-config/office-models'
import { providerKeeping, withoutModelNames } from '@/lib/model-config/provider-keeping'
import { zdrStandingOf } from '@/lib/model-config/zdr-standing'
import { isZdrOnlyForOrg } from '@/lib/organizations/service'
import type { OfficeFacts } from './setup-wire'

type Caller = Pick<AuthorizedSession, 'organizationId' | 'role' | 'permissions'>

export async function officeFacts(caller: Caller, locale: Locale): Promise<OfficeFacts> {
  const { organizationId } = caller
  const seesModels = canManageModels(caller)
  const [standing, models] = await Promise.all([
    isZdrOnlyForOrg(organizationId).then((zdrOnly) => zdrStandingOf(organizationId, zdrOnly)),
    seesModels ? officeModels(organizationId) : null,
  ])
  const keeping = providerKeeping(standing, modelName)
  return { storedIn: hostedIn(locale), keeping: seesModels ? keeping : withoutModelNames(keeping), models }
}
