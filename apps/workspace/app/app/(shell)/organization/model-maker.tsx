'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { organizationCopy } from '@/i18n/namespaces/organization'
import { countryName } from '@/lib/format'
import { makerOf } from '@/lib/model-config/model-makers'

/** Who makes the model whose id stands beside it, and where that company sits, as its record says. */
export function ModelMaker({ modelId }: { modelId: string | null | undefined }): JSX.Element | null {
  const t = useTranslations(organizationCopy)
  const { locale } = useLocale()
  const maker = modelId ? makerOf(modelId) : null
  if (!maker) return null
  return (
    <p className="mt-0.5 text-xs text-muted-foreground" data-testid="model-maker">
      {maker.seatCountryId
        ? t('models.maker', { company: maker.company, country: countryName(maker.seatCountryId, locale) })
        : t('models.makerWithoutCountry', { company: maker.company })}
    </p>
  )
}
