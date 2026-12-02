'use client'

import { useCallback, type JSX } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { openReviewAt, readReviewParams } from '@/features/documents'
import { PlanCheckPage, type OpenPlace } from '@/features/plan-checks'
import type { PlanCheckView } from '@/lib/plan-checks/wire'

/** The plan check's page with the project's review beside it: the two features meet here, not in each other. */
export function PlanCheckScreen({
  projectId,
  checkId,
  initial,
}: {
  projectId: string
  checkId: string
  initial: PlanCheckView
}): JSX.Element {
  const router = useRouter()
  const params = useSearchParams()
  const openPlace = useCallback<OpenPlace>(
    (target) =>
      void openReviewAt(target, {
        projectId,
        source: 'project',
        navigate: (href, how) => (how === 'replace' ? router.replace(href) : router.push(href)),
      }),
    [projectId, router]
  )
  return (
    <PlanCheckPage
      projectId={projectId}
      checkId={checkId}
      initial={initial}
      openPlace={openPlace}
      placeOpen={readReviewParams(params).documentId !== null}
    />
  )
}
