'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'

import { BackControl, useReturnLabel } from '@/components/shell/back-link'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { readTrail, type TrailEntry } from '@/lib/navigation/return-trail'
import { searchPageBack } from '../lib/search-hrefs'

export function SearchBackLink({ className }: { className?: string }): JSX.Element | null {
  const tCommon = useTranslations(commonCopy)
  const back = searchPageBack(useSearchParams())
  const [target, setTarget] = useState<TrailEntry | null>(null)
  useEffect(() => {
    if (!back) return setTarget(null)
    const pathname = back.split('?')[0]
    const visited = [...readTrail()].reverse().find((entry) => entry.path === pathname)
    setTarget({ path: back, label: visited?.label })
  }, [back])
  const label = useReturnLabel(target ?? (back ? { path: back } : null), tCommon('actions.back'))
  if (!back) return null
  return <BackControl href={back} label={label} className={className} quiet testId="search-back" />
}
