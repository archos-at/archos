'use client'

import type { JSX, MouseEvent } from 'react'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { TableCell, TableRow } from '@/components/ui/table'
import { useLocale, useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import type { TextPlacementList, TextPlacementView } from '@/lib/base-knowledge/platform/text-wire'
import { countryName } from '@/lib/format'
import { lawMapHref } from './law-map/request-link'

const TEXTS = '/api/platform/knowledge/texts'
const MAX_PAGES = 20
export const UNPLACED = '~'

export interface CorpusPlacement {
  loaded: boolean
  settled: boolean
  of: (fileName: string) => TextPlacementView | undefined
  groupOf: (fileName: string) => string
  compare: (left: string, right: string) => number
}

async function readPlacements(): Promise<TextPlacementView[] | null> {
  const texts: TextPlacementView[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query: string = cursor ? `?limit=500&cursor=${encodeURIComponent(cursor)}` : '?limit=500'
    const response = await fetch(`${TEXTS}${query}`).catch(() => null)
    if (!response?.ok) return null
    const body = (await response.json().catch(() => null)) as Partial<TextPlacementList> | null
    if (!Array.isArray(body?.texts)) return null
    texts.push(...body.texts)
    cursor = body.nextCursor ?? null
    if (!cursor) break
  }
  return texts
}

export function useCorpusPlacement(): CorpusPlacement {
  const [texts, setTexts] = useState<TextPlacementView[] | null | undefined>(undefined)
  useEffect(() => {
    let current = true
    void readPlacements().then((read) => (current ? setTexts(read) : undefined))
    return () => {
      current = false
    }
  }, [])
  return useMemo(() => {
    const byFile = new Map((texts ?? []).map((text) => [text.corpusFile, text]))
    const groupOf = (fileName: string) => (texts ? (byFile.get(fileName)?.countryId ?? UNPLACED) : '')
    const order = (fileName: string) => (groupOf(fileName) === UNPLACED ? 'ZZZ' : groupOf(fileName))
    return {
      loaded: Boolean(texts),
      settled: texts !== undefined,
      of: (fileName) => byFile.get(fileName),
      groupOf,
      compare: (left, right) => (order(left) < order(right) ? -1 : order(left) > order(right) ? 1 : 0),
    }
  }, [texts])
}

export function CorpusGroupRow({ group, colSpan }: { group: string; colSpan: number }): JSX.Element {
  const t = useTranslations(platformCopy)
  const { locale } = useLocale()
  return (
    <TableRow className="bg-desk hover:bg-desk" data-testid="corpus-group">
      <TableCell colSpan={colSpan} className="py-2">
        <span className="text-foreground text-xs font-medium">
          {group === UNPLACED ? t('knowledgeAdmin.placement.unplaced') : countryName(group, locale)}
        </span>
        {group === UNPLACED ? <span className="text-muted-foreground ml-2 text-xs">{t('knowledgeAdmin.placement.unplacedHint')}</span> : null}
      </TableCell>
    </TableRow>
  )
}

export function PlacementLine({ placement }: { placement: TextPlacementView | undefined }): JSX.Element | null {
  const t = useTranslations(platformCopy)
  if (!placement) return null
  const edition = [placement.workTitle, placement.editionLabel].filter(Boolean).join(' · ')
  const keep = (event: MouseEvent) => event.stopPropagation()
  return (
    <span className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-testid="corpus-placement">
      {edition ? <span className="truncate">{edition}</span> : null}
      {placement.changeRequestId ? (
        <Link
          href={lawMapHref(placement.countryId, placement.changeRequestId)}
          className="text-foreground underline underline-offset-2"
          onClick={keep}
        >
          {t('knowledgeAdmin.placement.request', { title: placement.changeRequestTitle ?? placement.changeRequestId })}
        </Link>
      ) : null}
      <Badge variant={placement.released ? 'success' : 'outline'}>
        {t(placement.released ? 'knowledgeAdmin.placement.released' : 'knowledgeAdmin.placement.pending')}
      </Badge>
    </span>
  )
}
