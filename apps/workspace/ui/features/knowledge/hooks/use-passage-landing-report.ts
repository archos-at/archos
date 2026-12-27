import { useEffect, useRef } from 'react'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { PassageHit } from '../components/pdf-document-view-helpers'

export interface PassageLanding {
  found: boolean
  fuzzy: boolean | null
  page_offset: number | null
}

export function passageLanding(page: number, hit: PassageHit | null): PassageLanding {
  return hit ? { found: true, fuzzy: hit.fuzzy, page_offset: hit.page - page } : { found: false, fuzzy: null, page_offset: null }
}

export function usePassageLandingReport({
  page,
  highlight,
  hit,
  passageMissing,
}: {
  page: number | null | undefined
  highlight: string | null | undefined
  hit: PassageHit | null
  passageMissing: boolean
}): void {
  const reported = useRef<string | null>(null)
  const sought = page && highlight?.trim() ? `${page}\u0000${highlight}` : null

  useEffect(() => {
    if (!sought || !page || reported.current === sought || (!hit && !passageMissing)) return
    reported.current = sought
    capturePosthog('passage_located', { ...passageLanding(page, hit) })
  }, [sought, page, hit, passageMissing])
}
