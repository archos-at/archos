import 'server-only'
import type { Locale } from '@/i18n/config'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageModels } from '@/lib/authz/organizations'
import { hostedIn } from '@/lib/legal'
import { chatModelName } from '@/lib/model-config/chat-model'
import { isZdrApplicableForOrg } from '@/lib/model-config/org-catalog'
import { isZdrOnlyForOrg } from '@/lib/organizations/service'
import type { OfficeFacts } from './setup-wire'

type Caller = Pick<AuthorizedSession, 'organizationId' | 'role' | 'permissions'>

export async function officeFacts(caller: Caller, locale: Locale): Promise<OfficeFacts> {
  const { organizationId } = caller
  const [asked, applies, answeredBy] = await Promise.all([
    isZdrOnlyForOrg(organizationId),
    isZdrApplicableForOrg(organizationId),
    canManageModels(caller) ? chatModelName(organizationId) : null,
  ])
  return { storedIn: hostedIn(locale), providersKeepNothing: asked && applies, answeredBy }
}
