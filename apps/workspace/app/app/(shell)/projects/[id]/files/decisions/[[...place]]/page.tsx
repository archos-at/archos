import type { JSX } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DecisionsPanel } from '@/features/decisions/components/decisions-panel'
import { getTranslations } from '@/i18n/server'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { withPageSession } from '@/lib/auth/require-auth'
import { isDecisionLogEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { findProjectInOrg } from '@/lib/projects/repository'
import { listDecisions } from '@/lib/project-decisions/reading'

interface DecisionsPageProps {
  params: Promise<{ id: string }>
}

const FIRST_PAGE = 200

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(decisionsCopy)
  return { title: t('title') }
}

export default async function DecisionsPage({ params }: DecisionsPageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    if (!isDecisionLogEnabled(session)) notFound()
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')
    const project = await findProjectInOrg(id, session.organizationId)
    if (!project) notFound()
    const initial = await listDecisions(session, id, { limit: FIRST_PAGE }).catch((error: unknown) => {
      console.error('[decisions] the log could not be read:', error)
      return null
    })
    return <DecisionsPanel projectId={id} collectionName={project.collectionName} initial={initial} />
  })
}
