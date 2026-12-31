'use client'

import type { JSX, Ref } from 'react'
import { useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { Job } from '@/adapters/api/jobs-client'
import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { draftFromTemplate } from '@/features/tasks'
import { ScheduleWizard, type ScheduleWizardHandle } from '@/features/jobs/schedule-wizard'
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
  const formRef = useRef<ScheduleWizardHandle>(null)
  const leaving = useUnsavedEditGuard({ dirty: () => formRef.current?.hasChanges() ?? false, onOpenChange: onLeave })
  return (
    <>
      <ProjectSectionActions>
        <Button size="sm" variant="ghost" className="text-muted-foreground phone:size-11 phone:p-0" onClick={() => leaving.onOpenChange(false)} data-testid="wizard-leave">
          <ArrowLeft className="size-4" aria-hidden />
          <span className="phone:sr-only">{t('recommended.back')}</span>
        </Button>
      </ProjectSectionActions>
      <div className="p-4 md:p-6" data-testid="template-setup">
        {template ? (
          <SetUpForm formRef={formRef} projectId={projectId} template={template} onSaved={onSaved} onLeave={onLeave} />
        ) : (
          <div className="flex flex-col gap-6" aria-hidden>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-6 w-2/5" />
            <Skeleton className="h-32 w-full" />
          </div>
        )}
      </div>
      {leaving.question}
    </>
  )
}

function SetUpForm({ formRef, projectId, template, onSaved, onLeave }: TemplateSetUpProps & { formRef: Ref<ScheduleWizardHandle>; template: TaskTemplateView }): JSX.Element {
  const [draft] = useState(() => draftFromTemplate(template))
  return <ScheduleWizard ref={formRef} projectId={projectId} job={null} draft={draft} onSaved={onSaved} onCancel={onLeave} />
}
