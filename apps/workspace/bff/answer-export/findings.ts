import type { DocBlock } from './blocks'
import { cell } from './blocks'
import { pageForReader } from '@/lib/documents/text-file-name'
import { sanitizeFindings } from '@/lib/conversations/message-findings'

type Translator = (key: string, values?: Record<string, string | number>) => string

export function findingsBlocks(findings: unknown, t: Translator): DocBlock[] {
  const sanitized = sanitizeFindings(findings)
  if (!sanitized) return []
  const rows = sanitized.items.map((item) => {
    const page = pageForReader(item.reference?.document, item.reference?.page)
    const reference = item.reference
      ? [
          item.reference.document,
          item.reference.section,
          page ? t('page', { page }) : undefined,
        ]
          .filter(Boolean)
          .join(' · ')
      : ''
    const citations = item.citations.map((n) => `[${n}]`).join('')
    const status = item.status ? t(`findingsMatrix.status.${item.status}`) : ''
    const grounding =
      item.grounding === 'sourced' ? '' : ` (${t(`findingsMatrix.grounding.${item.grounding}`)})`
    return [
      cell(item.area ? `${item.requirement} — ${item.area}` : item.requirement),
      cell(item.value ?? ''),
      cell([reference, citations].filter(Boolean).join(' ')),
      cell(`${status}${grounding}${item.comment ? `${status || grounding ? ' — ' : ''}${item.comment}` : ''}`),
    ]
  })
  return [
    { kind: 'heading', level: 2, text: t('findingsMatrix.title') },
    {
      kind: 'table',
      head: [
        t('findingsMatrix.requirement'),
        t('findingsMatrix.value'),
        t('findingsMatrix.reference'),
        t('findingsMatrix.status.label'),
      ],
      rows,
    },
  ]
}
