'use client'

import { useLocale, useTranslations } from '@/i18n'
import { workModeCopy } from '@/i18n/namespaces/work-mode'
import type { AskReason, Difference } from '@/lib/autonomy/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import { useElementCount } from '@/shared/hooks/use-element-count'

export interface DecisionWords {
  /** Null where nothing needs explaining: the person has everything asked. */
  needsYes: (asks: readonly AskReason[] | undefined) => string | null
  differences: (differs: readonly Difference[]) => string
}

/** In a few words why this one is asked, and how a result differs from what was announced. */
export function useDecisionWords(): DecisionWords {
  const t = useTranslations(workModeCopy)
  const { locale } = useLocale()
  const elements = useElementCount()
  const list = (said: readonly string[]): string => new Intl.ListFormat(locale).format([...new Set(said)])
  const reason = ({ code, count = 1, type = null }: AskReason): string => t(`asks.${code}`, { count, elements: elements(type, count) })
  return {
    needsYes: (asks = []) => (asks.length > 0 ? t('asks.needsYes', { reasons: asks.map(reason).join(CLAUSE_JOIN) }) : null),
    differences: (differs) =>
      list(
        differs.map(({ code, count = 1, type = null }) =>
          t(`differs.${code}`, { count, elements: elements(type, count) })
        )
      ),
  }
}
