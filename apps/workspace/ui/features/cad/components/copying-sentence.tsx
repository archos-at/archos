'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { ModelCopyStanding } from '@/lib/cad/states/state-wire'
import { formatMomentNamingToday } from '@/lib/format'
import { useCopyStanding } from '../hooks/use-copy-standing'
import { PlaceLink } from './place-link'

/** What the switch beside it does: since when copies come and who sees them, or what stays to be seen without them. */
export function CopyingSentence({ standing }: { standing: ModelCopyStanding }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { since } = useCopyStanding()(standing)
  const { newest, copying } = standing
  return (
    <p className="text-meta text-muted-foreground w-full text-pretty" data-testid="cad-copying-sentence" data-copying={copying.kind}>
      {since && <span className="text-foreground">{since} </span>}
      {copying.kind === 'on' ? (
        t('sharing.whileOn')
      ) : newest ? (
        <>
          {t('sharing.whileOff', { time: formatMomentNamingToday(newest.at, locale) })}{' '}
          <PlaceLink place="officeCopies" data-attr="cad-copying-delete-where" />
          .
        </>
      ) : (
        t('sharing.whileOffNone')
      )}
    </p>
  )
}
