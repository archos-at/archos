import type { JSX } from 'react'
import { Suspense } from 'react'
import { type Metadata } from 'next'
import { notFound } from 'next/navigation'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isInboundMailEnabled } from '@/lib/authz/feature-flags'
import { requireMailReviewer } from '@/lib/inbound-mail/access'
import { getInboundMailAddress } from '@/lib/inbound-mail/address-service'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getProjectUsage } from '@/lib/budgets/service'
import { findProjectIntake } from '@/lib/project-intake/repository'
import { getIntakeView } from '@/lib/project-intake/service'
import { getProjectActivity } from '@/lib/projects/activity'
import { getProjectOverviewData } from '@/lib/projects/overview-query'
import { projectOverviewReader } from '@/lib/projects/overview-reader'
import { getProjectMemory } from '@/lib/projects/service'
import { resolveProjectSettingsAccess } from '@/lib/projects/settings-access'
import { getProjectRecord } from '@/lib/projects/project-record-service'
import { getSimilarProjects } from '@/lib/references/service'
import { BentoCell } from '@/components/ui/bento'
import { Skeleton } from '@/components/ui/skeleton'
import { InboundMailAddressTile } from '@/features/inbound-mail/components/inbound-mail-address'
import { ProjectOverview } from '@/features/projects/components/overview/project-overview'
import { questionRound } from '@/features/project-intake/lib/question-round'
import { startsWithAQuestion } from '@/features/project-intake/lib/start'
import { SimilarProjectsTile } from '@/features/projects/components/overview/similar-projects-tile'
import { memoryGlanceOf } from '@/features/projects/lib/memory-glance'
import { settingsSectionHref } from '@/features/projects/lib/settings-sections'
import { getTranslations } from '@/i18n/server'
import { navCopy } from '@/i18n/namespaces/nav'

interface PageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(navCopy)
  return { title: t('sections.settings') }
}

export default async function ProjectOverviewPage({ params }: PageProps): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const { id } = await params
    await requireProjectAccess(session, id, 'project:view')

    const [data, access, activity, projectRecord, intake, mailAddress, memory] = await Promise.all([
      projectOverviewReader(session, id).then((reader) =>
        getProjectOverviewData(id, session.organizationId, reader)
      ),
      resolveProjectSettingsAccess(session, id),
      getProjectActivity(session, id),
      getProjectRecord(session, id),
      findProjectIntake(session.organizationId, id),
      isInboundMailEnabled(session) ? activeMailAddress(session, id) : null,
      getProjectMemory(session, id).then(memoryGlanceOf, (error: unknown) => {
        console.error('[projects] the memory could not be read for the overview:', error)
        return null
      }),
    ])
    if (!data) notFound()

    const usage = access.manageBudget ? await getProjectUsage(session, id) : null
    const setupOpen = intake !== null && intake.status !== 'completed'
    const setupView = intake ? await getIntakeView(session, id).catch(() => null) : null

    return (
      <ProjectOverview
        data={data}
        activity={activity}
        usage={usage}
        memory={memory}
        projectRecord={projectRecord}
        setupOpen={setupOpen}
        setupProgress={
          setupView
            ? {
                status: setupView.status,
                counts: setupView.counts,
                openQuestions: startsWithAQuestion(setupView) ? 0 : questionRound(setupView).openIds.length,
                profileStays: setupView.mode !== 'closing',
              }
            : undefined
        }
        similar={
          <Suspense
            fallback={
              <BentoCell span="wide">
                <Skeleton className="h-40 rounded-lg" />
              </BentoCell>
            }
          >
            <SimilarProjectsSlot projectId={id} />
          </Suspense>
        }
        inboundMailAddress={mailAddress ? <InboundMailAddressTile projectId={id} projectName={data.name} address={mailAddress} /> : undefined}
        access={{
          manage: access.manage,
          changeStatus: access.changeStatus,
          writeMemory: access.writeMemory,
          editProfile: access.editProfile,
          manageMembers: access.manageMembers,
        }}
      />
    )
  })
}

async function activeMailAddress(session: AuthorizedSession, projectId: string): Promise<string | null> {
  const reviews = await requireMailReviewer(session, projectId).then(() => true, () => false)
  if (!reviews) return null
  const view = await getInboundMailAddress(session, projectId).catch((error: unknown) => {
    console.error('[inbound-mail] the address could not be read:', error)
    return null
  })
  return view?.state === 'active' ? view.address : null
}

async function SimilarProjectsSlot({ projectId }: { projectId: string }): Promise<JSX.Element> {
  return withPageSession(async (session) => {
    const page = await getSimilarProjects(session, projectId)
    return (
      <SimilarProjectsTile
        page={page}
        href={settingsSectionHref(projectId, 'references')}
      />
    )
  })
}
