'use client'

import { useEffect, type JSX } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  CitationCard,
  CitationOpenButton,
  CitationPageThumbnail,
  CitationTitle,
  ExternalSourceLink,
  LocusLine,
  SHEET_OPEN_CLASSES,
  type ShownPeek,
} from '@/features/chat/cited-source'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { passageInWords } from '@/lib/documents/passage-in-words'
import { citedPlace } from '@/lib/pages/cited-place'
import { EVIDENCE_INK } from '@/shared/cards/look'
import type { PageSource } from '../lib/cited-documents'
import { viewerOf } from '../lib/cited-viewer'

const NOTE = 'text-muted-foreground text-xs leading-relaxed'
const TOOL = 'size-7 pointer-coarse:size-11'

function CitedSheet({ source: { found, ref }, isWide }: { source: PageSource; isWide: boolean }): JSX.Element | null {
  const { page, regions } = ref.locus ?? {}
  if (!found?.documentId || !/\.pdf$/i.test(found.fileName ?? '') || !page || !regions?.length) return null
  return <CitationPageThumbnail documentId={found.documentId} page={page} regions={regions} color={EVIDENCE_INK} wide={isWide} />
}

export function CitationPeek({
  source,
  presentation,
  openFromMarker,
  onOpen,
  onEdit,
  onRemove,
}: {
  source: PageSource
  presentation: ShownPeek['presentation']
  openFromMarker: ShownPeek['openFromMarker']
  onOpen: () => void
  onEdit?: () => void
  onRemove?: () => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tChat = useTranslations(chatCopy)
  const { ref, found, isKnown, number, citation } = source
  const { document } = ref
  const isSheet = presentation === 'sheet'
  const place = citedPlace({ clause: citation.clause, page: ref.locus?.page ?? null }, t)
  const viewer = viewerOf(source)
  const isInside = viewer !== null && viewer.kind !== 'address'
  useEffect(() => {
    openFromMarker.current = viewer ? onOpen : null
    return () => {
      openFromMarker.current = null
    }
  })
  return (
    <CitationCard
      presentation={presentation}
      tint={document.tint}
      kind={isKnown ? tChat(`sourcePreview.kinds.${document.kind}`) : t('citations.source')}
      title={<CitationTitle pressedNumber={isSheet ? undefined : number} document={document} />}
      place={place.length > 0 ? <p className="text-muted-foreground text-xs tabular-nums">{place.join(', ')}</p> : <LocusLine citation={ref} />}
      page={<CitedSheet source={source} isWide={isSheet} />}
      words={citation.quote ? passageInWords(document.fileName, citation.quote) : undefined}
      notes={
        <>
          {found?.standing === 'absent' && <p className={NOTE}>{t('citations.absent')}</p>}
          {found?.standing === 'no-document' && <p className={NOTE}>{t('citations.noDocument')}</p>}
        </>
      }
      actions={
        <>
          {isInside && <CitationOpenButton tint={document.tint} onOpen={onOpen} className={isSheet ? SHEET_OPEN_CLASSES : undefined} />}
          {document.url && <ExternalSourceLink url={document.url} tint={document.tint} />}
        </>
      }
      tools={
        onEdit && (
          <div className="-me-1 ms-auto flex shrink-0 items-center gap-0.5">
            <Button type="button" variant="ghost" size="icon" className={TOOL} aria-label={t('citations.edit')} title={t('citations.edit')} data-attr="page-citation-edit" onClick={onEdit}>
              <Pencil className="size-3.5" aria-hidden />
            </Button>
            <Button type="button" variant="ghost" size="icon" className={TOOL} aria-label={t('citations.remove')} title={t('citations.remove')} data-attr="page-citation-remove" onClick={onRemove}>
              <Trash2 className="size-3.5" aria-hidden />
            </Button>
          </div>
        )
      }
    />
  )
}
