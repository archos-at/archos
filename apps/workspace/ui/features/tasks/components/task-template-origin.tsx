'use client'

import type { JSX } from 'react'
import { useRef, useState } from 'react'
import { Link2, Link2Off } from 'lucide-react'
import { toast } from 'sonner'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { TaskView } from '@/lib/tasks/task-wire'
import { updateJob } from '@/adapters/api/jobs-client'

interface TaskTemplateOriginProps {
  projectId: string
  task: TaskView
  canManage: boolean
  onChanged: (task: TaskView) => void
  onEdit: (task: TaskView) => void
}

export function TaskTemplateOrigin({ projectId, task, canManage, onChanged, onEdit }: TaskTemplateOriginProps): JSX.Element | null {
  const t = useTranslations(tasksCopy)
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const template = task.template
  const sectionRef = useRef<HTMLElement>(null)
  useSwapFade(sectionRef, template ? `${template.id}:${template.follows}` : 'none')
  if (!template) return null

  const source = template.source === 'builtin' ? t('recommended.sourceBuiltin') : t('recommended.sourceOffice')
  const Icon = template.follows ? Link2 : Link2Off

  const follow = async () => {
    setPending(true)
    try {
      onChanged(await updateJob(projectId, task.id, { followTemplate: true }))
      setConfirming(false)
      toast.success(t('origin.followed'))
    } catch {
      toast.error(t('origin.followError'))
    } finally {
      setPending(false)
    }
  }

  return (
    <section
      ref={sectionRef}
      className="bg-sheet flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5 shadow-press"
      aria-label={t('origin.label')}
      data-testid="task-template-origin"
      data-follows={template.follows}
    >
      <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <div className="flex min-w-[min(100%,18rem)] flex-1 flex-col">
        <span className="text-name">
          {template.follows
            ? t('origin.follows', { name: template.name, source })
            : t('origin.customized', { name: template.name, source })}
        </span>
        <span className="text-meta text-muted-foreground">
          {template.follows ? t('origin.followsHint') : t('origin.customizedHint')}
        </span>
      </div>
      {canManage &&
        (template.follows ? (
          <Button type="button" size="sm" variant="secondary" onClick={() => onEdit(task)} data-testid="task-template-customize">
            {t('origin.customize')}
          </Button>
        ) : (
          <Button type="button" size="sm" variant="secondary" onClick={() => setConfirming(true)} data-testid="task-template-follow">
            {t('origin.follow')}
          </Button>
        ))}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('origin.followTitle')}
        description={t('origin.followDescription', { name: template.name })}
        confirmLabel={t('origin.followConfirm')}
        cancelLabel={t('origin.cancel')}
        pending={pending}
        onConfirm={follow}
      />
    </section>
  )
}
