'use client'

import { type Ref, useMemo } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { mediaTypeOf } from '@/lib/documents/preview-types'
import { PASSAGE_SOURCE_ATTRIBUTE } from '../lib/selected-passage'
import { parseDelimited } from '@/lib/text/delimited'
import { cn } from '@/lib/utils'

export function FileTextPage({
  text,
  truncated,
  contentType,
  truncatedLabel,
  passageSource,
  sourceRef,
  className,
}: {
  text: string
  truncated: boolean
  contentType: string | null | undefined
  truncatedLabel: string
  passageSource?: string
  sourceRef?: Ref<HTMLDivElement>
  className?: string
}) {
  const type = mediaTypeOf(contentType)
  const kind = type === 'text/csv' ? 'csv' : type === 'text/plain' ? 'plain' : 'markdown'
  const t = useTranslations(filesCopy)
  const table = useMemo(() => (kind === 'csv' ? parseDelimited(text) : null), [kind, text])
  const cut = table?.truncated ? t('preview.rowsTruncated', { count: table.rows.length }) : truncated ? truncatedLabel : null

  return (
    <div
      className={cn(
        'bg-sheet h-fit w-full max-w-[720px] overflow-hidden rounded-surface shadow-md',
        className
      )}
    >
      <div ref={sourceRef} className="overflow-x-auto p-4 @2xl:p-6" {...(passageSource ? { [PASSAGE_SOURCE_ATTRIBUTE]: passageSource } : {})}>
        {table ? (
          <DelimitedTable rows={table.rows} />
        ) : kind === 'plain' ? (
          <pre className="text-foreground whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed">
            {text}
          </pre>
        ) : (
          <MarkdownRenderer content={text} />
        )}
      </div>
      {cut !== null && (
        <p className="text-muted-foreground border-hairline border-t px-6 py-2.5 text-xs leading-relaxed" /* on the sheet: a hairline, no grey band */>
          {cut}
        </p>
      )}
    </div>
  )
}

function DelimitedTable({ rows }: { rows: string[][] }) {
  if (rows.length === 0) return null

  const [head, ...body] = rows
  const columns = Math.max(...rows.map((row) => row.length))

  return (
    <table className="w-full border-collapse text-left text-sm">
      <thead>
        <tr>
          {Array.from({ length: columns }, (_, index) => (
            <th
              key={index}
              className="text-foreground border-b px-2.5 py-1.5 align-bottom font-medium"
            >
              {head[index] ?? ''}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((row, rowIndex) => (
          <tr key={rowIndex} className="border-b last:border-b-0">
            {Array.from({ length: columns }, (_, index) => (
              <td key={index} className="text-foreground/90 px-2.5 py-1.5 align-top">
                {row[index] ?? ''}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
