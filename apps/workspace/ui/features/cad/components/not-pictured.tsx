'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { useElementWords } from '../hooks/use-element-words'
import { decisionOf, type ChangeOnCard } from '../lib/change-decision'
import { changedStories } from '../lib/changed-stories'

/** Says at the button which part of the change no picture on the card shows. */
export function NotPictured({ change, rows }: { change: ChangeOnCard; rows: readonly CadChangeRow[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useElementWords()
  if (!decisionOf(change).plan) return null
  const missing = changedStories(change, rows).filter(({ plan, elements }) => plan === null && elements > 0)
  if (missing.length === 0) return null
  return (
    <p className="text-meta mb-2 text-pretty tabular-nums [overflow-wrap:anywhere]" data-testid="cad-not-pictured">
      {t('plan.notPictured', {
        count: missing.reduce((sum, { elements }) => sum + elements, 0),
        stories: new Intl.ListFormat(locale).format(missing.map((one) => words.story(one))),
      })}
    </p>
  )
}
