'use client'

import type { JSX } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import type { TaskView } from '@/lib/tasks/task-wire'
import { HiddenBasis } from './hidden-basis'
import type { NewerDocument } from '../lib/grounding-diff'

export function TaskBasis({ task, newer }: { task: TaskView; newer: NewerDocument[] }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <section className="flex flex-col gap-2.5" aria-label={t('pane.basis')} data-testid="task-basis">
      <SectionLabel as="h3">{t('pane.basis')}</SectionLabel>
      {task.grounding ? (
        <>
          {task.grounding.documents.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {task.grounding.documents.map((doc) => {
                const moved = newer.find((entry) => entry.documentId === doc.documentId)
                const read = moved ? moved.readLabel : (doc.current?.versionLabel ?? null)
                return (
                  <span
                    key={doc.documentId}
                    className="bg-sheet text-meta inline-flex h-6 max-w-full items-center gap-1 rounded-full px-2.5 shadow-press"
                    data-testid="task-basis-file"
                  >
                    <span className="truncate">{doc.name}</span>
                    {read && <span className="text-muted-foreground shrink-0">· {read}</span>}
                    {moved && <NewerMark moved={moved} />}
                  </span>
                )
              })}
            </div>
          )}
          {task.grounding.guidelines.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {task.grounding.guidelines.map((guideline) => (
                <span key={`${guideline.kind}:${guideline.id}`} className="bg-desk text-meta inline-flex h-6 items-center rounded-full px-2.5">
                  {guideline.label}
                </span>
              ))}
            </div>
          )}
          <HiddenBasis count={task.grounding.hiddenDocuments} />
          {newer.length > 0 && (
            <p className="text-muted-foreground text-sm" data-testid="task-basis-newer">
              {t('pane.newerCount', { count: newer.length })}
            </p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground text-sm">{t('grounding.scope.project')}</p>
      )}
    </section>
  )
}

function NewerMark({ moved }: { moved: NewerDocument }): JSX.Element {
  const t = useTranslations(tasksCopy)
  return (
    <span className="text-muted-foreground shrink-0" data-testid="task-basis-newer-mark">
      {moved.versionLabel ? `· ${t('runs.newerMark', { label: moved.versionLabel })}` : `· ${t('runs.newerMarkUnlabelled')}`}
    </span>
  )
}
