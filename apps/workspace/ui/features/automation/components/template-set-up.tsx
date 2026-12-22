'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { Job } from '@/adapters/api/jobs-client'
import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { draftFromTemplate } from '@/features/tasks'
import { ScheduleWizard } from '@/features/jobs/components/schedule-wizard'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { TaskTemplateView } from '@/lib/task-templates/wire'

interface TemplateSetUpProps {
  projectId: string
  template: TaskTemplateView | null
  onSaved: (task: Job) => void
  onLeave: () => void
}

export function TemplateSetUp({ projectId, template, onSaved, onLeave }: TemplateSetUpProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <>
      <ProjectSectionActions>
        <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={onLeave} data-testid="wizard-leave">
          <ArrowLeft className="size-4" aria-hidden />
          {t('recommended.back')}
        </Button>
      </ProjectSectionActions>
      <div className="p-4 md:p-6" data-testid="template-setup">
        {template ? (
          <SetUpForm projectId={projectId} template={template} onSaved={onSaved} onLeave={onLeave} />
        ) : (
          <div className="flex flex-col gap-6" aria-hidden>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-6 w-2/5" />
            <Skeleton className="h-32 w-full" />
          </div>
        )}
      </div>
    </>
  )
}

function SetUpForm({ projectId, template, onSaved, onLeave }: TemplateSetUpProps & { template: TaskTemplateView }): JSX.Element {
  const [draft] = useState(() => draftFromTemplate(template))
  return <ScheduleWizard projectId={projectId} job={null} draft={draft} onSaved={onSaved} onCancel={onLeave} />
}
