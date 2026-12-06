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
  const stage = useMemo<StageFindings | null>(() => {
    const moves = findings.moves
      .filter(({ move }) => move.page === page)
      .map(({ key, move }) => ({ key, before: move.before, after: move.after, label: words.move(move).title }))
    const picked = [...findings.openings.apart, ...findings.openings.matched].find(
      ({ key, opening }) => key === shown && opening.page === page,
    )
    const opening = picked
      ? {
          key: picked.key,
          box: picked.opening,
          label: t('compare.openings.place', { name: words.opening(picked.opening).name }),
          apart: picked.opening.counterpart === 'wall',
        }
      : null
    const here = opening !== null || moves.some(({ key }) => key === shown)
    return moves.length > 0 || opening ? { moves, opening, shown: here ? shown : null } : null
  }, [findings, page, shown, words, t])
  return { findings, count: findingCount(findings), words, shown, show, stage }
}
