'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'
import { SettingsGroup, SettingsRow } from '@/components/settings/settings-rows'
import type { ProjectRecordView } from '@/lib/projects/project-record-types'
import type { IntakeCounts, IntakeStatus } from '@/lib/project-intake/types'
import { useLocale, useTranslations, type Translator } from '@/i18n'
import { intakeShellCopy } from '@/i18n/namespaces/intake-shell'
import { settingsCopy } from '@/i18n/namespaces/settings'
import { formatBytes } from '@/lib/format'
import type { ProjectUsage } from '@/lib/budgets/project-usage'
import type { ProjectOverviewData } from '../../types'
import type { MemoryGlance } from '../../lib/memory-glance'
import { settingsSectionHref } from '../../lib/settings-sections'
import { ProjectLifecycleGroup } from '../project-lifecycle-group'
import { ProjectRenameDialog } from '../project-rename-dialog'
import { ProjectRecordRows } from '../project-record'
import { askedLine, type ProjectActivityView } from './activity-panel'
import { MembersRow, MemoryRow, UsageRow } from './section-rows'

export interface ProjectOverviewAccess {
  manage: boolean
  changeStatus: boolean
  writeMemory: boolean
  editProfile: boolean
  manageMembers: boolean
}

export interface OverviewSetupProgress {
  status: IntakeStatus
  counts: IntakeCounts | null
  openQuestions: number
  /** The profile is open to changes on any day, so nothing in it waits to be reviewed. */
  profileStays?: boolean
}

export interface ProjectOverviewProps {
  data: ProjectOverviewData
  activity: ProjectActivityView
  usage: ProjectUsage | null
  memory: MemoryGlance | null
  projectRecord?: ProjectRecordView
  similar?: ReactNode
  setupOpen?: boolean
  setupProgress?: OverviewSetupProgress
  showSkills?: boolean
  access: ProjectOverviewAccess
  inboundMailAddress?: ReactNode
}

export function ProjectOverview({
  data,
  activity,
  usage,
  memory,
  projectRecord,
  similar,
  setupOpen = false,
  setupProgress,
  showSkills = false,
  access,
  inboundMailAddress,
}: ProjectOverviewProps): JSX.Element {
  const t = useTranslations(settingsCopy)
  const tSetup = useTranslations(intakeShellCopy)
  const { locale } = useLocale()
  const [renaming, setRenaming] = useState(false)
  const id = data.id
  const projectPath = `/app/projects/${encodeURIComponent(id)}`
  const settingUp = setupOpen || (setupProgress !== undefined && setupProgress.status !== 'completed')
  const settledProfile = access.editProfile && setupProgress?.status === 'completed' ? setupProgress : null
  const briefing = access.editProfile && !settingUp ? `${projectPath}/intake` : undefined
  const summary = data.profileDisplay?.summary?.trim()

  return (
    <div className="flex max-w-3xl flex-col gap-7" data-testid="project-overview">
      {settingUp && (
        <SettingsGroup>
          <SettingsRow
            label={t('project.overview.openSetup')}
            value={setupProgress && setupOpenNote(setupProgress, tSetup)}
            href={`${projectPath}/setup`}
            data-testid="overview-setup"
          />
        </SettingsGroup>
      )}
      {settledProfile && !settledProfile.profileStays && settledProfile.openQuestions > 0 && (
        <SettingsGroup>
          <SettingsRow
            label={tSetup('overview.questions', { count: settledProfile.openQuestions })}
            href={`${projectPath}/setup?step=questions`}
            data-testid="overview-open-questions"
          />
        </SettingsGroup>
      )}

      <SettingsGroup title={t('project.overview.about')} data-testid="overview-about">
        <SettingsRow
          label={t('project.overview.name')}
          value={data.name}
          onClick={access.manage ? () => setRenaming(true) : undefined}
          data-attr="project-rename-open"
          data-testid="overview-name"
        />
        {projectRecord && <ProjectRecordRows projectId={id} projectRecord={projectRecord} addressHref={briefing} />}
        {inboundMailAddress}
        <SettingsRow
          label={t('project.overview.briefing')}
          value={summary ? undefined : t('project.overview.briefingEmpty')}
          detail={summary}
          href={briefing}
          data-testid="overview-briefing"
        />
        {settledProfile?.profileStays && (
          <SettingsRow
            label={tSetup('overview.profile')}
            href={`${projectPath}/setup?step=profile`}
            data-testid="overview-project-details"
          />
        )}
      </SettingsGroup>

      <SettingsGroup title={t('project.overview.sections')} data-testid="overview-sections">
        {access.manageMembers && <MembersRow projectId={id} href={settingsSectionHref(id, 'members')} />}
        <MemoryRow memory={memory} href={settingsSectionHref(id, 'memory')} />
        {showSkills && <SettingsRow label={t('project.nav.skills')} href={settingsSectionHref(id, 'skills')} data-testid="overview-skills" />}
        {usage ? (
          <UsageRow usage={usage} href={settingsSectionHref(id, 'usage')} />
        ) : (
          <SettingsRow
            label={t('project.overview.activity.thisMonth')}
            value={askedLine(activity, t)}
            data-testid="overview-activity"
          />
        )}
        <SettingsRow
          label={t('project.nav.documents')}
          value={
            data.documentCount === 0
              ? t('project.overview.documents.empty')
              : `${t('project.overview.documents.count', { count: data.documentCount })} · ${formatBytes(data.totalFileSize, locale)}`
          }
          href={settingsSectionHref(id, 'documents')}
          data-testid="overview-documents"
        />
        <SettingsRow label={t('project.nav.design')} href={settingsSectionHref(id, 'design')} data-testid="overview-design" />
        {similar}
      </SettingsGroup>

      {access.changeStatus && (
        <ProjectLifecycleGroup
          projectId={id}
          projectName={data.name}
          lifecycle={data.lifecycle}
          profile={data.profile}
          canWriteMemory={access.writeMemory}
        />
      )}

      {access.manage && (
        <ProjectRenameDialog projectId={id} projectName={data.name} open={renaming} onOpenChange={setRenaming} />
      )}
    </div>
  )
}

export function setupOpenNote({ status, counts, openQuestions, profileStays }: OverviewSetupProgress, tSetup: Translator): string | undefined {
  if (status === 'reading') return tSetup('overview.reading')
  if (openQuestions > 0) return tSetup('overview.questions', { count: openQuestions })
  return !profileStays && counts && counts.suggested > 0 ? tSetup('overview.review') : undefined
}
