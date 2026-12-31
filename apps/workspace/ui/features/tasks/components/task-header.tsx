'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { MessageSquare, MoreHorizontal, Pencil, Pin, Play, BookmarkPlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import { saveJobAsTemplate, setJobPinned, updateJob } from '@/adapters/api/jobs-client'
import { capturePosthog } from '@/lib/analytics/posthog'
import { hadItsTurn } from '../lib/one-off'
import { useWhenLine } from './use-when-line'

interface TaskHeaderProps {
  projectId: string
  task: TaskView
  lastRun: TaskRunView | null
  running: boolean
  canManage: boolean
  canPin: boolean
  onChanged: (task: TaskView) => void
  onDelete: (task: TaskView) => void
  onEdit: (task: TaskView) => void
  onRun: () => void
  onChangeInChat: () => void
}

export function TaskHeader({
  projectId,
  task,
  lastRun,
  running,
  canManage,
  canPin,
  onChanged,
  onDelete,
  onEdit,
  onRun,
  onChangeInChat,
}: TaskHeaderProps): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tj = useTranslations(jobsCopy)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const pinned = task.pinnedAt !== null
  const scheduled = (task.scheduleCron !== null || task.dueAt !== null) && !hadItsTurn(task, lastRun)

  const togglePin = async () => {
    try {
      onChanged(await setJobPinned(projectId, task.id, !pinned))
    } catch {
      toast.error(t('pane.pinError'))
    }
  }

  const toggleEnabled = async () => {
    const enabled = !task.enabled
    try {
      onChanged(await updateJob(projectId, task.id, { enabled }))
      capturePosthog('job_enabled_changed', { enabled })
    } catch {
      toast.error(tj('list.toggleError'))
    }
  }

  const saveTemplate = async () => {
    try {
      await saveJobAsTemplate(projectId, task.id)
      toast.success(t('pane.templateSaved'))
    } catch {
      toast.error(t('pane.templateError'))
    }
  }

  const when = useWhenLine(task, lastRun)

  return (
    <header className="flex flex-col gap-3" data-testid="task-header">
      <div className="flex flex-col gap-1">
        <h2 className="text-page-title text-balance min-w-0 break-words">{task.name}</h2>
        <span className="text-muted-foreground text-sm">{when}</span>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" loading={running} onClick={onRun} data-testid="task-page-run">
            <Play className="size-4" aria-hidden />
            {t('rerun.first')}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={onChangeInChat} data-testid="task-page-change">
            <MessageSquare className="size-4" aria-hidden />
            {t('pane.changeInChat')}
          </Button>
          {(scheduled || !task.enabled) && (
            <Button type="button" size="sm" variant="secondary" onClick={() => void toggleEnabled()} data-testid="task-page-toggle-enabled">
              {task.enabled ? t('pane.pause') : t('pane.resume')}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={t('pane.more')} data-testid="task-page-more">
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
              <DropdownMenuItem onSelect={() => onEdit(task)}>
                <Pencil className="size-4" aria-hidden />
                {t('pane.edit')}
              </DropdownMenuItem>
              {canPin && (
                <DropdownMenuItem onSelect={() => void togglePin()} data-testid="task-page-pin">
                  <Pin className="size-4" aria-hidden />
                  {pinned ? t('pane.unpin') : t('pane.pin')}
                </DropdownMenuItem>
              )}
              {canPin && <DropdownMenuItem onSelect={() => void saveTemplate()} data-testid="task-page-save-template">
                <BookmarkPlus className="size-4" aria-hidden />
                <span className="flex flex-col">
                  <span>{t('pane.saveTemplate')}</span>
                  <span className="text-meta text-muted-foreground">{t('pane.saveTemplateHint')}</span>
                </span>
              </DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)} data-testid="task-page-delete">
                <Trash2 className="size-4" aria-hidden />
                {t('pane.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        tone="destructive"
        title={tj('deleteDialog.title', { name: task.name })}
        description={tj('deleteDialog.description')}
        confirmLabel={tj('deleteDialog.confirm')}
        cancelLabel={tj('deleteDialog.cancel')}
        onConfirm={() => {
          setConfirmDelete(false)
          onDelete(task)
        }}
      />
    </header>
  )
}
