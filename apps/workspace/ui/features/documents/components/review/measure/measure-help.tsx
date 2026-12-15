'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { MOD } from '@/components/shell/shortcuts'
import { ToolHelp, type HelpGesture, type HelpPlace } from '../tool-help'

export function MeasureHelp({ touch, onSheet, place }: { touch: boolean; onSheet: boolean; place?: HelpPlace }): JSX.Element {
  const t = useTranslations(filesCopy)
  const device = touch ? 'touch' : 'pointer'
  const gestures: HelpGesture[] = (
    touch ? (['line', 'area'] as const) : (['line', 'area', 'rectangle'] as const)
  ).map((gesture) => ({
    id: gesture,
    picture: gesture,
    name: t(`review.measure.help.${gesture}.name`),
    does: t(`review.measure.help.${gesture}.${device}`),
  }))
  return (
    <ToolHelp
      id="measure"
      title={t('review.measure.help.title')}
      touch={touch}
      place={place}
      gestures={gestures}
      note={onSheet ? t('review.measure.help.sheet') : undefined}
      keys={(['free', 'undo', 'cancel'] as const).map((key) => ({
        key: key === 'free' ? MOD : t(`review.measure.help.keys.${key}.key`),
        does: t(`review.measure.help.keys.${key}.does`),
      }))}
    />
  )
}
