'use client'

import type { FC } from 'react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { CitedDocument } from '../lib/citations'
import { MARKER_PILL, markerTint } from './marker-pill'

export const CitationTitle: FC<{ pressedNumber?: number; document: CitedDocument }> = ({
  pressedNumber,
  document: { title, tint },
}) => {
  const t = useTranslations(chatCopy)
  if (pressedNumber === undefined) return <>{title}</>
  return (
    <>
      {title}{' '}
      <span
        role="img"
        aria-label={t('answerSources.sourceNumber', { number: pressedNumber })}
        className={MARKER_PILL}
        style={markerTint(tint)}
      >
        {pressedNumber}
      </span>
    </>
  )
}
