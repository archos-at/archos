import type { Translator } from '@/i18n/translate'
import type { PageCitation } from '@/lib/text/page-citations'

const STARTS_WITH_A_FIGURE = /^\d/

/** Where in its source a citation points, as a person says it: a numbered clause is named as one, "§ 88" speaks for itself. */
export function citedPlace({ clause, page }: Pick<PageCitation, 'clause' | 'page'>, t: Translator): string[] {
  const inWords = clause && (STARTS_WITH_A_FIGURE.test(clause) ? t('citations.atClause', { clause }) : clause)
  return [...(inWords ? [inWords] : []), ...(page ? [t('citations.atPage', { page })] : [])]
}
