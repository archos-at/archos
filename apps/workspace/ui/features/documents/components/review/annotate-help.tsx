'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { ToolHelp } from './tool-help'

export function AnnotateHelp({ touch, side }: { touch: boolean; side?: 'top' | 'left' }): JSX.Element {
  const t = useTranslations(filesCopy)
  const device = touch ? 'touch' : 'pointer'
  return (
    <ToolHelp
      id="annotate"
      title={t('review.annotateHelp.title')}
      touch={touch}
      side={side}
      gestures={(['pin', 'frame'] as const).map((gesture) => ({
        id: gesture,
        picture: gesture,
        name: t(`review.annotateHelp.${gesture}.name`),
        does: t(`review.annotateHelp.${gesture}.${device}`),
      }))}
      note={t('review.annotateHelp.after')}
      keys={[
        {
          key: t('review.annotateHelp.keys.cancel.key'),
          does: t('review.annotateHelp.keys.cancel.does'),
        },
      ]}
    />
  )
}
