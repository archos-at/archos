'use client'

import Link from 'next/link'
import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { ModelCopyStanding } from '@/lib/cad/states/state-wire'
import { formatMomentNamingToday } from '@/lib/format'
import { useCopyStanding } from '../hooks/use-copy-standing'
import { OFFICE_COPIES_PATH } from '../lib/office'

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
          <Link href={OFFICE_COPIES_PATH} className="text-foreground underline underline-offset-4" data-attr="cad-copying-delete-where">
            {t('sharing.whileOffWhere')}
          </Link>
          .
        </>
      ) : (
        t('sharing.whileOffNone')
      )}
    </p>
  )
}
