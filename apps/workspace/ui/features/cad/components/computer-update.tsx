'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadUpdatesCopy } from '@/i18n/namespaces/cad-updates'
import type { CadNewerArrives, OfficeComputerUpdate, OfficeComputerView } from '@/lib/cad/office-wire'
import { formatMomentNamingToday } from '@/lib/format'

const NAMED_REASONS = ['key', 'signature', 'manifest', 'no_archive', 'not_later', 'pipe', 'download', 'size', 'sha256', 'unpack', 'no_status', 'exits'] as const
type NamedReason = (typeof NAMED_REASONS)[number]
const isNamed = (reason: string): reason is NamedReason => (NAMED_REASONS as readonly string[]).includes(reason)

const ARRIVAL_WORDS = { itself: 'coming', office: 'waitingOffice', later: 'later', installer: 'byIt', off: 'byItOnly' } as const satisfies Record<CadNewerArrives['by'], string>

const SETTLED_BY_VERSION: readonly OfficeComputerUpdate['outcome'][] = ['started', 'installed']

function useUpdateWords(): (update: OfficeComputerUpdate) => string {
  const t = useTranslations(cadUpdatesCopy)
  const { locale } = useLocale()
  return ({ version, part, outcome, reason, at }) => {
    const why = reason === null ? '' : isNamed(reason) ? t(`reasons.${reason}`) : t('reasons.other', { reason })
    const words = outcome === 'staged' && part === 'installer' ? 'stagedInstaller' : outcome
    return t(`computer.${words}`, { version, time: formatMomentNamingToday(at, locale), reason: why })
  }
}

export function ComputerUpdate({ computer }: { computer: OfficeComputerView }): JSX.Element | null {
  const t = useTranslations(cadUpdatesCopy)
  const { locale } = useLocale()
  const wordsOf = useUpdateWords()
  const { update, updatesBy, updatesItself, newerVersion, newerArrives } = computer
  const newsOfNow = update && !(SETTLED_BY_VERSION.includes(update.outcome) && update.version !== computer.version) ? wordsOf(update) : null
  const arrival =
    newerVersion && newerArrives && !(newsOfNow && update?.version === newerVersion)
      ? t(`computer.${ARRIVAL_WORDS[newerArrives.by]}`, { version: newerVersion, time: newerArrives.by === 'later' ? formatMomentNamingToday(newerArrives.from, locale) : '' })
      : null
  const held = newerArrives?.by === 'office' || newerArrives?.by === 'later'
  const setBy = updatesBy === 'automatic' && (!updatesItself || held) ? null : updatesBy
  const said = [setBy ? t(`computer.${setBy}`) : null, arrival, newsOfNow].filter(Boolean)
  if (said.length === 0) return null
  return (
    <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]" data-testid="office-computer-update">
      {said.join(' · ')}
    </p>
  )
}
