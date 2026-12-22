'use client'

import { useCallback, useEffect, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { CadDoorway } from '@/features/cad'
import { useLocale, type Locale } from '@/i18n'

/** `spoken` is the CAD program's own language, for a person who has not chosen one yet. */
export function CadEntry({ spoken }: { spoken: Locale | null }): JSX.Element {
  const router = useRouter()
  const { setLocale } = useLocale()
  useEffect(() => {
    if (spoken) setLocale(spoken)
  }, [setLocale, spoken])
  const enter = useCallback(
    (projectId: string) => router.replace(`/app/projects/${encodeURIComponent(projectId)}/chat`),
    [router]
  )
  return <CadDoorway onProject={enter} />
}
