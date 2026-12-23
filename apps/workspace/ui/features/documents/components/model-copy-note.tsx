'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { ModelCopy } from '@/lib/documents/model-copy'
import { formatMoment } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Tells the file that follows an open model from one of the same name that somebody put there. */
export function ModelCopyNote({ copy, className }: { copy: ModelCopy; className?: string }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const time = formatMoment(copy.at, locale)
  const text = copy.by ? t('status.modelCopyBy', { time, name: copy.by }) : t('status.modelCopy', { time })
  return (
    <p role="note" className={cn('text-meta text-muted-foreground text-pretty [overflow-wrap:anywhere]', className)} data-testid="model-copy-note">
      {text}
    </p>
  )
}
