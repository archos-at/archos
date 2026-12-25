'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { StageFindings } from './finding-places'
import { findingCount, findingsOf, type PlanFindings } from './lib/findings'
import type { PageAnswer } from './lib/regions'
import { useFindingWords, type FindingWords } from './plan-findings'
import type { CompareRegion } from './types'

export interface PlanFindingsState {
  findings: PlanFindings
  count: number
  words: FindingWords
  shown: string | null
  show: (key: string | null) => void
  preview: (key: string | null) => void
  stage: StageFindings | null
}

export function usePlanFindings(
  answers: ReadonlyMap<number, PageAnswer>,
  regions: readonly CompareRegion[],
  page: number,
): PlanFindingsState {
  const t = useTranslations(filesCopy)
  const findings = useMemo(() => findingsOf(answers), [answers])
  const words = useFindingWords(regions)
  const [shown, show] = useState<string | null>(null)
  const [previewed, preview] = useState<string | null>(null)
  const active = previewed ?? shown
  const lone = useMemo(
    () => findings.openings.apart.filter(({ opening }) => opening.page === page).map(({ opening }) => ({ side: opening.side, box: opening })),
    [findings, page],
  )
  const stage = useMemo<StageFindings | null>(() => {
    const moves = findings.moves
      .filter(({ move }) => move.page === page)
      .map(({ key, move }) => ({ key, before: move.before, after: move.after, label: words.move(move).title }))
    const { apart, matched } = findings.openings
    const openings = [...apart, ...matched.filter(({ key }) => key === active)]
      .filter(({ opening }) => opening.page === page)
      .map(({ key, opening }) => {
        const { name } = words.opening(opening)
        return { key, box: opening, words: name, name: t('compare.openings.place', { name }), apart: opening.counterpart === 'wall', active: key === active, pressed: key === shown }
      })
    const here = [...openings, ...moves].some(({ key }) => key === active)
    return moves.length > 0 || openings.length > 0 ? { moves, openings, lone, shown: here ? active : null, preview, choose: show } : null
  }, [findings, page, lone, shown, active, words, t])
  return { findings, count: findingCount(findings), words, shown, show, preview, stage }
}
