'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, MessageSquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CommentPin } from '@/components/ui/comment-pin'
import { markInk } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import type { CheckStage } from '../hooks/use-model-check'
import type { CheckFinding } from '../lib/check-stage'

/** Walks through every place the agent judged, one after the other, and hands the element in view on. Before there is a judgement it is where to ask for one. */
export function CheckWalk({
  findings,
  check,
  onGo,
  onAsk,
  askHref,
}: {
  findings: readonly CheckFinding[]
  check: CheckStage
  onGo: (finding: CheckFinding) => void
  onAsk: (() => void) | null
  askHref: string | null
}): JSX.Element | null {
  const t = useTranslations(bimCopy)
  const { active } = check
  if (findings.length === 0 && !active && !askHref) return null
  return (
    <div className="flex shrink-0 items-center gap-1 border-t p-2" data-testid="model-check-walk">
      {findings.length > 0 && <Steps findings={findings} active={active} onGo={onGo} />}
      {active && <Actions here={active} check={check} onAsk={onAsk} />}
      {!active && findings.length === 0 && askHref && (
        <Button asChild size="sm" className="flex-1" data-attr="model-check-judge">
          <Link href={askHref}>{t('compliance.ask')}</Link>
        </Button>
      )}
    </div>
  )
}

function Steps({ findings, active, onGo }: { findings: readonly CheckFinding[]; active: CheckFinding | null; onGo: (finding: CheckFinding) => void }): JSX.Element {
  const t = useTranslations(bimCopy)
  const at = findings.findIndex(({ topic, globalId }) => topic === active?.topic && globalId === active.globalId)
  const step = (finding: CheckFinding | undefined, label: string, Icon: typeof ChevronLeft, attr: string): JSX.Element => (
    <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={label} title={label} disabled={!finding} data-attr={attr} onClick={() => finding && onGo(finding)}>
      <Icon className="size-4" aria-hidden />
    </Button>
  )
  return (
    <>
      {step(findings[at - 1], t('compliance.walk.previous'), ChevronLeft, 'model-check-previous')}
      <span className="min-w-16 text-center text-sm tabular-nums" aria-live="polite">
        {at < 0
          ? t(findings.length === 1 ? 'compliance.walk.countOne' : 'compliance.walk.count', { count: findings.length })
          : t('compliance.walk.position', { number: at + 1, count: findings.length })}
      </span>
      {step(findings[at + 1], t('compliance.walk.next'), ChevronRight, 'model-check-next')}
    </>
  )
}

function Actions({ here, check, onAsk }: { here: CheckFinding; check: CheckStage; onAsk: (() => void) | null }): JSX.Element {
  const t = useTranslations(bimCopy)
  const note = check.noted.get(here.globalId)
  return (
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
  )
}
