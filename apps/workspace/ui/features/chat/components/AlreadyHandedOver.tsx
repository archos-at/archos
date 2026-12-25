'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { filesCopy } from '@/i18n/namespaces/files'
import { projectIssueHref, type IssueOfAnswer } from '@/lib/project-issues/wire'

export function AlreadyHandedOver({
  points,
  onAgain,
  onClose,
}: {
  points: readonly IssueOfAnswer[]
  onAgain: () => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(chatCopy)
  const tFiles = useTranslations(filesCopy)
  return (
    <>
      <ul className="-mx-2 divide-y" data-testid="handed-points">
        {points.map((point) => (
          <li key={point.id}>
            <Link
              href={projectIssueHref(point.projectId, point.id)}
              onClick={onClose}
              data-attr="handed-point-open"
              className="hover:bg-hover flex min-h-11 flex-col justify-center gap-0.5 rounded-control px-2 py-2"
            >
              <span className="text-foreground text-sm font-medium">
                {tFiles('openPoints.issue.title', { number: point.number })}
                <span className="text-muted-foreground font-normal">
                  {' · '}
                  {point.assigneeName ?? tFiles('openPoints.issue.fields.nobody')}
                  {' · '}
                  {tFiles(`openPoints.issue.status.${point.status}`)}
                </span>
              </span>
              <span className="text-muted-foreground line-clamp-2 text-xs">{point.body}</span>
            </Link>
          </li>
        ))}
      </ul>
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onAgain} data-attr="hand-over-again" data-testid="hand-over-again">
          {t('handOver.again')}
        </Button>
        <Button type="button" onClick={onClose} data-attr="hand-over-cancel">
          {t('handOver.close')}
        </Button>
      </DialogFooter>
    </>
  )
}
