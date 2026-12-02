'use client'

import type { JSX } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { dossierCopy } from '@/i18n/namespaces/dossier'
import { CLAUSE_JOIN } from '@/lib/format'
import type { SheetEntry, SheetListResponse } from '@/lib/sheets/sheet-wire'
import { BriefDisclosure } from './brief-disclosure'
import { DocumentLink } from './document-dossier'

type Translate = ReturnType<typeof useTranslations>

const NAMED_STOREYS = new Set(['basement', 'lower_ground', 'ground', 'upper', 'mezzanine', 'attic'])
const NUMBERED_STOREY = /^(lower|upper)_([1-9]\d*)$/

export function storeyLabel(t: Translate, locale: string, storey: string): string | null {
  if (NAMED_STOREYS.has(storey)) return t(`sheets.storeys.${storey}`)
  const numbered = NUMBERED_STOREY.exec(storey)
  if (!numbered) return null
  const n = Number(numbered[2])
  if (numbered[1] === 'lower') return t('sheets.storeys.lower', { n })
  return t(`sheets.storeys.upperNumbered.${new Intl.PluralRules(locale, { type: 'ordinal' }).select(n)}`, { n })
}

export function sheetLabel(t: Translate, locale: string, sheet: SheetEntry): string {
  const what = sheet.view ? t(`sheets.views.${sheet.view}`) : sheet.kind ? t(`sheets.kinds.${sheet.kind}`) : null
  return [
    sheet.drawingNumber ?? t('sheets.noNumber'),
    what,
    what && sheet.storey ? storeyLabel(t, locale, sheet.storey) : null,
    sheet.revisionIndex ? t('sheets.index', { index: sheet.revisionIndex }) : null,
    sheet.scale,
  ]
    .filter((part): part is string => Boolean(part))
    .join(CLAUSE_JOIN)
}

function SheetLine({ sheet, projectId }: { sheet: SheetEntry; projectId: string }): JSX.Element {
  const t = useTranslations(dossierCopy)
  const { locale } = useLocale()
  return (
    <li className="flex min-w-0 flex-col gap-0.5" data-testid="sheet-index-row">
      <span className="text-foreground text-[13px] leading-snug tabular-nums [overflow-wrap:anywhere]">
        {sheetLabel(t, locale, sheet)}
      </span>
      <span className="text-meta text-muted-foreground flex min-w-0 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
        <span>
          <DocumentLink projectId={projectId} document={{ documentId: sheet.documentId, name: sheet.documentName }} />{' '}
          <span className="tabular-nums">{t('sheets.page', { page: sheet.page })}</span>
        </span>
        {sheet.laterIndex && (
          <span className="text-foreground" data-testid="sheet-later-index">
            {t('sheets.laterIndex', { index: sheet.laterIndex.revisionIndex, name: sheet.laterIndex.documentName })}
          </span>
        )}
      </span>
    </li>
  )
}

export function SheetIndexSection({
  projectId,
  response,
}: {
  projectId: string
  response: SheetListResponse
}): JSX.Element | null {
  const t = useTranslations(dossierCopy)
  const { sheets } = response
  if (sheets.length === 0) return null
  const numbers = [...new Set(sheets.map((sheet) => sheet.drawingNumber).filter((number): number is string => !!number))]
  const summary = [t('sheets.count', { count: sheets.length }), numbers.slice(0, 6).join(', ')].filter(Boolean).join(CLAUSE_JOIN)
  return (
    <BriefDisclosure id="folder-brief-sheets" title={t('sheets.title')} summary={summary}>
      <p className="text-meta text-muted-foreground">{t('sheets.hint')}</p>
      <ul className="flex flex-col gap-2">
        {sheets.map((sheet) => (
          <SheetLine key={`${sheet.documentId}-${sheet.page}`} sheet={sheet} projectId={projectId} />
        ))}
      </ul>
      {(response.nextCursor || response.truncated) && <p className="text-meta text-muted-foreground">{t('sheets.more')}</p>}
    </BriefDisclosure>
  )
}
