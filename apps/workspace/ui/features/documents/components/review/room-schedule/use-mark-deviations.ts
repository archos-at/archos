'use client'

import { useCallback, useState } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { roomScheduleCopy } from '@/i18n/namespaces/room-schedule'
import type { AnnotationBatchMark } from '@/lib/annotations/batch-wire'
import { MAX_FINDING_SUBJECT, type NotRaisedView } from '@/lib/annotations/set-aside-wire'
import { isLive } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { RoomScheduleCheck } from '../../../hooks/use-room-schedule-check'
import { deviations, markableOn, markBasis, type Finding } from '../../../lib/room-schedule-findings'

export type MarkState =
  | { phase: 'idle' }
  | { phase: 'running'; done: number; count: number }
  | { phase: 'done'; count: number; notRaised: NotRaisedView[] }
  | { phase: 'failed' }

export interface PlannedMark {
  finding: Finding
  body: string
  basis: string
}

export function useMarkDeviations(review: DocumentReview, check: RoomScheduleCheck) {
  const t = useTranslations(roomScheduleCopy)
  const { locale } = useLocale()
  const [state, setState] = useState<MarkState>({ phase: 'idle' })

  const planned: PlannedMark[] = markableOn(review.documentId, check.items).flatMap((finding) => {
    if (!finding.compared || !finding.row) return []
    const body = deviations(t, locale, finding.compared).join('; ')
    return [{ finding, body, basis: markBasis(t, check.schedule?.filename ?? '', finding.row) }]
  })
  const open = planned.filter(
    ({ finding, body }) =>
      !review.annotations.some(
        (mark) => isLive(mark) && mark.kind === 'defect' && mark.page === finding.plan?.page && mark.body === body
      )
  )

  const mark = useCallback(async () => {
    const marks: AnnotationBatchMark[] = open.flatMap(({ finding, body, basis }) => {
      const plan = finding.plan
      if (!plan) return []
      const [x, y, w, h] = plan.box
      const size = { w: Math.min(Math.max(w, 0.005), 1 - x), h: Math.min(Math.max(h, 0.005), 1 - y) }
      const subject = finding.number ?? finding.row?.number ?? null
      return [
        {
          page: plan.page,
          shape: 'region' as const,
          x,
          y,
          ...size,
          kind: 'defect' as const,
          body,
          basis,
          finding: 'deviation' as const,
          ...(subject ? { subject: subject.slice(0, MAX_FINDING_SUBJECT) } : {}),
        },
      ]
    })
    if (marks.length === 0) return
    setState({ phase: 'running', done: 0, count: marks.length })
    const created = await review.createBatch(marks).catch(() => null)
    if (!created) {
      setState({ phase: 'failed' })
      return
    }
    review.select(null)
    setState({ phase: 'done', count: created.annotations.length, notRaised: created.notRaised })
  }, [open, review])

  return { planned: planned.length, open: open.length, state, mark }
}
