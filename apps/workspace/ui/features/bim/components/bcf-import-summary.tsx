import type { JSX } from 'react'
import type { useTranslations } from '@/i18n'
import { AnnotationRequestError } from '@/lib/annotations/client'
import type { BcfImportResult } from '@/lib/annotations/bcf-import-wire'
import { importNotes, importTally } from '../lib/bcf-client'

type Translate = ReturnType<typeof useTranslations>

export function importedText(
  t: Translate,
  result: BcfImportResult
): { title: string; description: JSX.Element | undefined } {
  const tally = importTally(result)
  const title =
    tally.length === 0
      ? t('marks.bcf.nothing')
      : t('marks.bcf.imported', {
          tally: tally.map(({ kind, count }) => t(`marks.bcf.tally.${kind}`, { count })).join(', '),
        })
  const withoutView = result.topics.filter((topic) => topic.reason === 'no_view').length
  const lines = [
    result.otherModel ? t('marks.bcf.otherModel') : null,
    withoutView === 1
      ? t('marks.bcf.noViewOne')
      : withoutView > 1
        ? t('marks.bcf.noView', { count: withoutView })
        : null,
    ...importNotes(result).map(({ line, numbers }) =>
      t(`marks.bcf.notes.${line}`, { numbers: numbers.map((number) => `#${number}`).join(', ') })
    ),
  ].filter((line): line is string => line !== null)
  const description =
    lines.length > 0 ? (
      <ul className="mt-1 space-y-1" data-testid="marks-bcf-import-notes">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    ) : undefined
  return { title, description }
}

const REFUSALS: Readonly<Record<string, string>> = {
  'model-not-ready': 'marks.bcf.notReady',
  'other-project': 'marks.bcf.otherProject',
  held: 'marks.bcf.held',
}

export function importFailure(t: Translate, error: unknown): string {
  if (!(error instanceof AnnotationRequestError)) return t('marks.bcf.importFailed')
  const refusal = error.reason ? REFUSALS[error.reason] : undefined
  if (refusal) return t(refusal)
  if (error.status === 403) return t('marks.bcf.mayNotWrite')
  if (error.status === 422 || error.status === 413) return t('marks.bcf.importRefused')
  return t('marks.bcf.importFailed')
}
