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
  const reason = ({ code, count = 1, type = null, names = [] }: AskReason): string => {
    if (code === 'deletes_elements') return t('asks.deletes_elements', { elements: elements(type, count) })
    if (code === 'stays_in_project' && names.length > 0) return t('asks.stays_named', { names: list(names) })
    return t(`asks.${code}`, { count })
  }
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
