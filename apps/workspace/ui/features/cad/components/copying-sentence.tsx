'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import { formatMoment } from '@/lib/format'

/** What the switch beside it does: when copies come and who sees them, or what stays to be seen without it. */
export function CopyingSentence({ shared }: { shared: CadSharedModelView }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { newest, sharing, switchedOff } = shared
  const words =
    sharing === 'on'
      ? t('sharing.whileOn')
      : newest
        ? t('sharing.whileOff', { time: formatMoment(newest.at, locale) })
        : t('sharing.whileOffNone')
  const since = sharing === 'paused' && switchedOff ? { time: formatMoment(switchedOff.at, locale), by: switchedOff.by } : null
  return (
    <p className="text-meta text-muted-foreground w-full text-pretty" data-testid="cad-copying-sentence">
      {since && <span className="text-foreground">{since.by ? t('sharing.offSinceBy', { time: since.time, name: since.by }) : t('sharing.offSince', { time: since.time })} </span>}
      {words}
    </p>
  )
}
