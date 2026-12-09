import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { isAuthzRefusal } from '@/lib/api/errors'
import { withPageSession } from '@/lib/auth/require-auth'
import { getPlanCheck } from '@/lib/plan-checks/service'
import { getTranslations } from '@/i18n/server'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { PlanCheckScreen } from './plan-check-screen'

interface PlanCheckRouteProps {
  params: Promise<{ id: string; checkId: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(planChecksCopy)
  return { title: t('name') }
}

export default async function PlanCheckRoute({ params }: PlanCheckRouteProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id, checkId } = await params
    const initial = await getPlanCheck(session, id, checkId).catch((error: unknown) => {
      if (isAuthzRefusal(error) || (error as { status?: unknown })?.status === 404) notFound()
      throw error
    })
    return <PlanCheckScreen projectId={id} checkId={checkId} initial={initial} />
  })
}
