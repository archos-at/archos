'use client'

import type { JSX } from 'react'
import { CircleCheck, ScanLine } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import { sentenceCase } from '../../../lib/count-label'
import type { SheetReading } from '../../../lib/sheet-reading'
import { formatScaleRatio } from '../../../lib/tape-format'

export function readParts(reading: Extract<SheetReading, { state: 'read' }>, t: ReturnType<typeof useTranslations>, locale: string): string[] {
  return [
    reading.rooms > 0 ? t('read.rooms', { count: reading.rooms }) : null,
    ...reading.symbols.map((tally) =>
      tally.words
        ? t('read.symbol', { count: tally.count, label: sentenceCase(tally.words, locale) })
        : t(`read.kinds.${tally.kind ?? 'other'}` as 'read.kinds.other', { count: tally.count })
    ),
    reading.scaleRatio ? t('read.scale', { ratio: formatScaleRatio(reading.scaleRatio, locale) }) : null,
  ].filter((part): part is string => part !== null)
}

export function SheetReadLine({ reading }: { reading: SheetReading }): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const { locale } = useLocale()
  const line = (long: string, short: string) => (
    <>
      <span className="truncate max-sm:hidden">{long}</span>
      <span className="truncate sm:hidden">{short}</span>
    </>
  )
  let body: JSX.Element
  if (reading.state === 'reading') {
    body = (
      <>
        <Spinner size="sm" />
        <span className="truncate">{t('read.reading')}</span>
      </>
    )
  } else if (reading.state === 'read' && reading.scan) {
    const long = [t('read.scan'), reading.printedAreas > 0 ? t('read.scanRooms', { count: reading.printedAreas }) : null].filter(Boolean).join(' ')
    body = (
      <>
        <ScanLine className="text-warning size-3.5 shrink-0" aria-hidden />
        {line(long, t('read.scanShort'))}
      </>
    )
  } else {
    const parts = reading.state === 'read' ? readParts(reading, t, locale) : []
    body =
      parts.length === 0 ? (
        <span className="truncate">{t('read.unread')}</span>
      ) : (
        <>
          <CircleCheck className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          {line(t('read.line', { parts: parts.join(', ') }), t('read.short', { parts: parts.slice(0, 2).join(', ') }))}
        </>
      )
  }
  return (
    <p
      role="status"
      data-testid="sheet-read-line"
      data-state={reading.state}
      data-scan={reading.state === 'read' && reading.scan ? true : undefined}
      className="text-meta text-muted-foreground flex h-9 shrink-0 items-center gap-2 border-b px-3 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]"
    >
      {body}
    </p>
  )
}
