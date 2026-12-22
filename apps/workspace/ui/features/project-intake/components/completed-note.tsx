'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { CheckCircle2, CircleHelp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyStateDisc } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { IntakeView } from '@/lib/project-intake/types'
import { questionRound } from '../lib/question-round'
import { projectChatHref } from './reading/reading-chat-band'

export const formatMonth = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`

export function CompletedNote({ view, onAnswer }: { view: IntakeView; onAnswer?: () => void }): JSX.Element {
  const t = useTranslations(projectIntakeCopy)
  const open = questionRound(view).openIds.length
  const canAnswer = open > 0 && view.canDecide
  const title =
    view.mode === 'closing' ? t('complete.doneClosing') : open > 0 ? t('complete.doneOpen', { count: open }) : t('complete.done')
  return (
    <section
      role="status"
      className="bg-card flex flex-col gap-4 rounded-lg p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between"
      data-testid="intake-completed"
    >
      <div className="flex min-w-0 items-start gap-3">
        <EmptyStateDisc icon={open > 0 ? CircleHelp : CheckCircle2} size="sm" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-muted-foreground text-sm">{t(canAnswer ? 'complete.doneOpenHint' : 'complete.doneHint')}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 sm:shrink-0">
        {canAnswer && onAnswer && (
          <Button type="button" variant="secondary" size="sm" onClick={onAnswer} data-attr="intake-answer-open">
            {t('complete.answerOpen')}
          </Button>
        )}
        <Button asChild size="sm">
          <Link href={projectChatHref(view.projectId)} replace>{t('complete.openProject')}</Link>
        </Button>
      </div>
    </section>
  )
}
