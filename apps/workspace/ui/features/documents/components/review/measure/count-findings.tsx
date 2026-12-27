'use client'

import { UNDO_MS } from '@/components/ui/undo-toast'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { Flag } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { FINDING_STATES, type FindingState } from '@/lib/annotations/finding'
import type { AnnotationBatchMark } from '@/lib/annotations/batch-wire'
import type { AnnotationBatchResponse } from '@/lib/annotations/client'
import type { NotRaisedView } from '@/lib/annotations/set-aside-wire'
import { NotRaisedEarlier } from './not-raised-earlier'
import { typing } from '@/components/ui/typing-target'
import { isUndoKey } from '../../../hooks/use-undo-shortcut'
import type { PersonKind } from '@/lib/annotations/types'

const KIND_OF: Readonly<Record<FindingState, PersonKind>> = {
  deviation: 'defect',
  undecidable: 'question',
  met: 'hint',
  not_read: 'hint',
}

type Box = readonly [number, number, number, number]

export function countFindingMarks(
  boxes: readonly Box[],
  page: number,
  finding: FindingState,
  bodyOf: (index: number, total: number) => string
): AnnotationBatchMark[] {
  const total = boxes.length
  return boxes.map(([x, y, w, h], index) => ({
    page,
    shape: 'region',
    x,
    y,
    w: Math.min(Math.max(w, 0.005), 1 - x),
    h: Math.min(Math.max(h, 0.005), 1 - y),
    kind: KIND_OF[finding],
    body: bodyOf(index + 1, total),
    finding,
  }))
}

type Phase =
  | { at: 'idle' }
  | { at: 'held'; finding: FindingState }
  | { at: 'busy' }
  | { at: 'done'; total: number; notRaised: readonly NotRaisedView[] }
  | { at: 'undone' }
  | { at: 'failed'; finding: FindingState }

export function CountFindings({
  boxes,
  page,
  name,
  onCreate,
  undoMs = UNDO_MS,
}: {
  boxes: readonly Box[]
  page: number
  name: string
  onCreate: (marks: AnnotationBatchMark[]) => Promise<unknown>
  undoMs?: number
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [phase, setPhase] = useState<Phase>({ at: 'idle' })
  const chosen = useRef<{ finding: FindingState; marks: AnnotationBatchMark[] } | null>(null)
  const total = boxes.length

  const send = useCallback(async () => {
    const held = chosen.current
    if (!held) return
    setPhase({ at: 'busy' })
    try {
      const made = (await onCreate(held.marks)) as Partial<AnnotationBatchResponse> | undefined
      const notRaised = made?.notRaised ?? []
      setPhase({ at: 'done', total: made?.annotations?.length ?? held.marks.length, notRaised })
    } catch {
      setPhase({ at: 'failed', finding: held.finding })
    }
  }, [onCreate])
  const sendNow = useRef(send)
  useEffect(() => {
    sendNow.current = send
  }, [send])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commit = useCallback(() => {
    if (timer.current === null) return
    clearTimeout(timer.current)
    timer.current = null
    void sendNow.current()
  }, [])
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') commit()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', commit)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', commit)
      commit()
    }
  }, [commit])

  const takeBack = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    chosen.current = null
    setPhase({ at: 'undone' })
  }, [])

  // The office's shortcut stands back while a dialog is open, and the review is one.
  const held = phase.at === 'held'
  useEffect(() => {
    if (!held) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isUndoKey(event) || typing(event.target)) return
      event.preventDefault()
      takeBack()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [held, takeBack])

  const mark = (finding: FindingState) => {
    const label = name.trim()
    chosen.current = {
      finding,
      marks: countFindingMarks(boxes, page, finding, (index, of) =>
        label
          ? t('review.measure.count.findings.bodyNamed', { name: label, index, total: of })
          : t('review.measure.count.findings.body', { index, total: of })
      ),
    }
    setPhase({ at: 'held', finding })
    if (timer.current === null) timer.current = setTimeout(commit, undoMs)
  }

  if (total === 0) return null
  if (phase.at === 'held') {
    return (
      <span className="flex items-center gap-2" role="status" data-testid="measure-count-findings-held">
        <span>
          {t('review.measure.count.findings.held', {
            total,
            state: t(`review.finding.states.${phase.finding}`),
          })}
        </span>
        <Button
          size="sm"
          variant="secondary"
          className="h-7 text-xs pointer-coarse:h-11"
          data-testid="measure-count-findings-undo"
          onClick={takeBack}
        >
          {t('review.measure.count.findings.undo')}
        </Button>
      </span>
    )
  }
  if (phase.at === 'busy') {
    return (
      <span className="flex items-center gap-1.5" role="status" data-testid="measure-count-findings-busy">
        <Spinner size="sm" />
        {t('review.measure.count.findings.busy')}
      </span>
    )
  }
  if (phase.at === 'done') {
    return (
      <span className="flex flex-col gap-1">
        <span role="status" data-testid="measure-count-findings-done">
          {t('review.measure.count.findings.done', { total: phase.total })}
        </span>
        <NotRaisedEarlier items={phase.notRaised} />
      </span>
    )
  }
  return (
    <>
      {phase.at === 'undone' && (
        <span role="status" data-testid="measure-count-findings-undone">
          {t('review.measure.count.findings.undone')}
        </span>
      )}
      {phase.at === 'failed' && (
        <span role="alert" className="arrives text-destructive" data-testid="measure-count-findings-failed">
          {t('review.measure.count.findings.failed')}
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 px-2.5 text-xs font-normal pointer-coarse:h-11"
            aria-label={t('review.measure.count.findings.actionLabel', { total })}
            data-testid="measure-count-findings"
          >
            <Flag className="size-3.5" aria-hidden />
            {phase.at === 'failed' ? t('review.measure.count.findings.retry') : t('review.measure.count.findings.action')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{t('review.measure.count.findings.choose')}</DropdownMenuLabel>
          {FINDING_STATES.map((finding) => (
            <DropdownMenuItem
              key={finding}
              onSelect={() => mark(finding)}
              data-testid={`measure-count-findings-${finding}`}
            >
              {t(`review.finding.states.${finding}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
