import type { JSX } from 'react'
import { type Metadata } from 'next'
import { withPageSession } from '@/lib/auth/require-auth'
import { canManageBudgets } from '@/lib/authz/organizations'
import { Card, CardContent } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { BudgetUsageCard } from '../budget-usage-card'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.budgets.title') }
}

export default async function OrganizationBudgetsPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const t = await getTranslations(organizationCopy)

    const isAdmin = canManageBudgets(session)

    return (
      <div className="flex flex-col gap-6" data-after-placeholder="">
        <PageHeader titleClassName="transition-none!" title={t('sections.budgets.title')} subtitle={isAdmin ? t('sections.budgets.subtitle') : t('budgets.memberDescription')} />

        <Card>
          <CardContent>
            <BudgetUsageCard isAdmin={isAdmin} />
          </CardContent>
        </Card>
      </div>
    )
  })
}
