'use client'

import type { JSX } from 'react'
import { ChevronLeft, ChevronRight, MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CommentPin } from '@/components/ui/comment-pin'
import { markInk } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import type { CheckStage } from '../hooks/use-model-check'
import type { CheckFinding } from '../lib/check-stage'

/** Walks through every open place, one after the other, and hands the one in view on. */
export function CheckWalk({
  findings,
  check,
  onGo,
  onAsk,
}: {
  findings: readonly CheckFinding[]
  check: CheckStage
  onGo: (finding: CheckFinding) => void
  onAsk: (() => void) | null
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const at = findings.findIndex(({ number }) => number === check.active?.number)
  const here = at < 0 ? null : findings[at]
  const note = here && check.noted.get(here.globalId)
  const open = t(findings.length === 1 ? 'compliance.walk.countOne' : 'compliance.walk.count', { count: findings.length })
  const previous = at > 0 ? findings[at - 1] : null
  const next = findings[at + 1] ?? null
  const step = (finding: CheckFinding | null, label: string, Icon: typeof ChevronLeft, attr: string): JSX.Element => (
    <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={label} title={label} disabled={!finding} data-attr={attr} onClick={() => finding && onGo(finding)}>
      <Icon className="size-4" aria-hidden />
    </Button>
  )
  return (
    <div className="flex shrink-0 items-center gap-1 border-t p-2" data-testid="model-check-walk">
      {step(previous, t('compliance.walk.previous'), ChevronLeft, 'model-check-previous')}
      <span className="min-w-16 text-center text-sm tabular-nums" aria-live="polite">
        {here ? t('compliance.walk.position', { number: here.number, count: findings.length }) : open}
      </span>
      {step(next, t('compliance.walk.next'), ChevronRight, 'model-check-next')}
      {here && (
        <div className="ml-auto flex gap-1">
          {onAsk && (
            <Button type="button" size="sm" variant="ghost" data-attr="model-check-ask" onClick={onAsk}>
              {t('view.ask')}
            </Button>
          )}
          {note && (
            <Button type="button" size="sm" variant="secondary" data-attr="model-check-note-open" onClick={() => check.openNote(note.id)}>
              <CommentPin as="span" color={markInk(note)} className="size-4 min-w-4 shadow-none" />
              {t('compliance.walk.noted')}
            </Button>
          )}
          {!note && check.annotate && (
            <Button type="button" size="sm" variant="secondary" data-attr="model-check-annotate" onClick={() => check.annotate?.(here)}>
              <MessageSquarePlus className="size-3.5" aria-hidden />
              {t('view.annotate')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
