'use client'

import { useState, type JSX } from 'react'
import { Lock, PauseCircle, Trash2 } from 'lucide-react'
import { SettingsGroup, SettingsRow } from '@/components/settings/settings-rows'
import { useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import type { ProjectProfile } from '@/lib/project-profile/types'
import type { ProjectLifecycleView } from '@/lib/projects/project-status'
import { useProjectLifecycle } from '../lib/use-project-lifecycle'
import { ProjectDeleteDialog } from './project-delete-dialog'

export interface ProjectLifecycleGroupProps {
  projectId: string
  projectName: string
  lifecycle: ProjectLifecycleView
  profile?: ProjectProfile | null
  canWriteMemory?: boolean
}

/** Resuming and reopening stand in the `ProjectStatusBanner` over every page of a project that is not active. */
export function ProjectLifecycleGroup({
  projectId,
  projectName,
  lifecycle,
  profile = null,
  canWriteMemory = false,
}: ProjectLifecycleGroupProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const [deleting, setDeleting] = useState(false)
  const controls = useProjectLifecycle({ projectId, lifecycle, profile, canWriteMemory })
  const { status } = lifecycle

  return (
    <>
      <SettingsGroup label={t('lifecycle.card.heading')} data-testid="project-lifecycle">
        <SettingsRow
          label={t('lifecycle.card.heading')}
          value={t(`card.status.${status}`)}
          detail={status === 'closed' ? t(`lifecycle.outcome.${lifecycle.closedOutcome ?? 'completed'}`) : undefined}
          data-testid="project-lifecycle-status"
        />
        {status === 'active' && (
          <SettingsRow
            icon={PauseCircle}
            label={t('lifecycle.card.pause')}
            detail={t('lifecycle.card.pauseHint')}
            onClick={() => void controls.pause()}
            disabled={controls.pending}
            data-attr="project-pause"
          />
        )}
        {status !== 'closed' && (
          <SettingsRow
            icon={Lock}
            label={t('lifecycle.card.close')}
            detail={t('lifecycle.card.closeHint')}
            onClick={controls.requestClose}
            disabled={controls.pending}
            data-attr="project-close"
          />
        )}
      </SettingsGroup>
      <SettingsGroup label={t('lifecycle.card.delete')}>
        <SettingsRow
          icon={Trash2}
          tone="destructive"
          label={t('lifecycle.card.delete')}
          onClick={() => setDeleting(true)}
          data-attr="project-delete-open"
        />
      </SettingsGroup>
      {controls.dialogs}
      <ProjectDeleteDialog projectId={projectId} projectName={projectName} open={deleting} onOpenChange={setDeleting} />
    </>
  )
}
