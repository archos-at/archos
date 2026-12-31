import type { JSX } from 'react'
import { NoAccessCard } from '@/components/settings/no-access-card'
import { getLocale, getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { colleaguesToAsk } from '@/lib/organizations/colleagues-to-ask'

export async function noOfficeAccess({ organizationId }: Pick<AuthorizedSession, 'organizationId'>, reason: 'notAdmin' | 'access.notAllowed' = 'notAdmin'): Promise<JSX.Element> {
  const [t, locale, colleagues] = await Promise.all([
    getTranslations(organizationCopy),
    getLocale(),
    colleaguesToAsk(organizationId, ORG_PERMISSIONS.membersManage),
  ])
  const names = new Intl.ListFormat(locale, { type: 'disjunction' }).format(colleagues)
  return (
    <NoAccessCard
      title={t(`${reason}.title`)}
      description={colleagues.length > 0 ? t(`${reason}.askNamed`, { names }) : t(`${reason}.description`)}
    />
  )
}
