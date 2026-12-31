import { useCallback } from 'react'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import type { RevisionQuestionSeries } from '@/lib/documents/document-wire'
import type { RevisionQuestionView } from '../lib/revision-question-client'

const SHEETS_NAMED = 3

/** A clash is decided between the two plans; a judgement that only was not read from the title block stays a yes or no. */
export const asksWhichIsNewer = (question: RevisionQuestionView, documentId: string): boolean =>
  question.doubts.some((doubt) => doubt !== 'reading') || (question.doubts.length > 0 && question.sheets[0]?.newerId !== documentId)

/** The plan the question is read on, with its printed index; none where it stands over a folder. */
export interface QuestionPlace {
  documentId: string
  index: string | null
}

export function useQuestionWords(): (question: RevisionQuestionView, place?: QuestionPlace) => string {
  const t = useTranslations(documentChangesCopy)
  return useCallback(
    (question, place) => {
      const documentId = place?.documentId
      const sheetOf = ({ number, title, newest }: RevisionQuestionSeries): string =>
        number ? t('link.sheetNumber', { number }) : t('link.named', { name: title ?? newest.filename })
      const newestOf = ({ newest }: RevisionQuestionSeries): string =>
        newest.index ? t('chip.index', { index: newest.index }) : t('link.named', { name: newest.filename })
      const { older, series, sheets, doubts } = question
      const [first] = series
      if (question.basis === 'upload') return t('link.chosen', { name: older.filename })
      if (documentId && doubts.length > 0 && asksWhichIsNewer(question, documentId)) {
        const other = sheets[0]?.newerId === documentId ? older.filename : first?.newest.filename
        return t('link.doubted', { name: other ?? older.filename, doubts: doubts.map((doubt) => t(`link.doubt.${doubt}`)).join('. ') })
      }
      if (!first || (sheets[0]?.newerId === documentId && series.every(({ count }) => count === 2))) {
        const others = sheets.length - 1
        return others > 0 ? t('link.questionSet', { name: older.filename, count: others }) : t('link.question', { name: older.filename })
      }
      const onlyFileNames = !first.number && !first.title && !first.newest.index
      if (series.length === 1 && onlyFileNames) return t('link.question', { name: older.filename })
      const own = place?.index && first.newest.id !== documentId ? t('chip.index', { index: place.index }) : null
      if (series.length === 1 && own) return t('link.seriesHere', { count: first.count, sheet: sheetOf(first), own, newest: newestOf(first) })
      if (series.length === 1) return t('link.series', { count: first.count, sheet: sheetOf(first), newest: newestOf(first) })
      const named = series.slice(0, SHEETS_NAMED).map((one) => t('link.newestOf', { sheet: sheetOf(one), newest: newestOf(one) }))
      const rest = series.length - named.length
      return t('link.seriesSet', {
        count: series.length,
        sheets: rest > 0 ? t('link.seriesMore', { sheets: named.join(', '), count: rest }) : named.join(', '),
      })
    },
    [t]
  )
}
