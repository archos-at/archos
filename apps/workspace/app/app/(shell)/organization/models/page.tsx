import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Cpu, KeyRound } from 'lucide-react'
import { withPageSession } from '@/lib/auth/require-auth'
import { canManageModels } from '@/lib/authz/organizations'
import { FEATURE_FLAGS, isFeatureEnabled, isModelSettingsEnabled } from '@/lib/authz/feature-flags'
import { NoAccessCard } from '@/components/settings/no-access-card'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/page-header'
import { getTranslations } from '@/i18n/server'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { ModelConfigCard } from '../model-config-card'
import { LlmCredentialsCard } from '../llm-credentials-card'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(organizationCopy)
  return { title: t('sections.models.title') }
}

export default async function OrganizationModelsPage(): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isModelSettingsEnabled(session)) notFound()
    const t = await getTranslations(organizationCopy)

    const models =
      canManageModels(session) && isFeatureEnabled(session, FEATURE_FLAGS.modelConfiguration)
    const byok = canManageModels(session) && isFeatureEnabled(session, FEATURE_FLAGS.byokLlm)

    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t('sections.models.title')} subtitle={t('sections.models.subtitle')} />

        {models && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Cpu className="size-4 text-muted-foreground" aria-hidden />
                {t('models.title')}
              </CardTitle>
              <CardDescription>{t('models.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <ModelConfigCard />
            </CardContent>
          </Card>
        )}

        {byok && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4 text-muted-foreground" aria-hidden />
                {t('byok.title')}
              </CardTitle>
              <CardDescription>{t('byok.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <LlmCredentialsCard />
            </CardContent>
          </Card>
        )}

        {!models && !byok && (
          <NoAccessCard title={t('notAdmin.title')} description={t('notAdmin.description')} />
        )}
      </div>
    )
  })
}
