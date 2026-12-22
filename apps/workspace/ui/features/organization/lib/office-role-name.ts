import type { Translator } from '@/i18n'
import { findRoleSpec } from '@/lib/authz/catalog'

const NAMED_ROLES: ReadonlySet<string> = new Set([
  'member',
  'admin',
  'org-auditor',
  'org-billing-admin',
  'org-compliance-officer',
  'org-knowledge-manager',
  'org-user-admin',
])

export function officeRoleName(slug: string | null, t: Translator, given?: string): string {
  if (!slug) return t('access.people.noRole')
  return NAMED_ROLES.has(slug) ? t(`invite.roles.${slug}`) : (given ?? findRoleSpec(slug)?.name ?? slug)
}
