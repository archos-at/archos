'use client'

import { useEffect, useRef, useState, type CSSProperties, type FC } from 'react'
import { Lock } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { iconForTint } from '@/features/layout/components/SourceSignalChip'
import { cn } from '@/lib/utils'
import { citationNumbers, documentTabLabel, type CitedDocument } from '../lib/citations'
import { documentLocation, documentLocationDetail } from '../lib/derivation-basis'
import { documentEdition, documentShortName } from '../lib/document-names'
import { isFilePeekVisible, useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { useSeatBesideChat } from '@/features/documents/stores/seat-beside-chat'
import { lightSources, useIsSourceLit } from '../source-light'
import { markerTint, MARKER_PILL } from './marker-pill'
import { revealOnShelf } from './card-shelf'
import { useClosedProjectNote, useSourceMeta } from './source-notes'
import { SourcePreviewChip } from './SourcePreview'

const MOST_NUMBERS = 3

const isFileOf = (file: { id: string; filename: string } | null, { storedDocumentId, fileName }: CitedDocument): boolean =>
  file !== null && (storedDocumentId ? file.id === storedDocumentId : file.filename === fileName)

/** One document an answer read or stands on: its name, its place in the file and, once cited, its numbers. */
export const SourceCard: FC<{ document: CitedDocument; anchorPrefix: string; numbered: boolean }> = ({ document: doc, anchorPrefix, numbered }) => {
  const t = useTranslations(chatCopy)
  const metaFor = useSourceMeta()
  const closedNote = useClosedProjectNote()(doc)
  const Icon = iconForTint(doc.tint)
  const numbers = numbered ? citationNumbers(doc) : []
  const lit = useIsSourceLit(anchorPrefix, numbers)
  const isOpen = useFilePreviewStore((state) => isFilePeekVisible(state) && isFileOf(state.file, doc))
  const isLent = useSeatBesideChat((state) => state.fileName !== null && !doc.storedDocumentId && state.fileName === doc.fileName)
  const [isPointed, setPointed] = useState(false)
  const card = useRef<HTMLDivElement | null>(null)
  const isSought = isOpen || isLent || (lit && !isPointed)
  useEffect(() => {
    if (isSought) revealOnShelf(card.current)
  }, [isSought])
  const point = (on: boolean): void => {
    if (on === isPointed) return
    setPointed(on)
    if (numbers.length > 0) lightSources(anchorPrefix, numbers, on)
  }
  const fileName = doc.fileName ?? doc.title
  const edition = documentEdition(fileName, doc.title)
  const title = edition ? `${documentShortName(fileName, doc.title)}, ${edition}` : doc.title
  const location = documentLocation(t, doc)
  return (
    <div
      ref={card}
      data-source-card
      data-shows-beside=""
      data-lit={lit || undefined}
      data-open={isOpen || isLent || undefined}
      data-pointed={isPointed || undefined}
      onPointerMove={() => point(true)}
      onPointerLeave={() => point(false)}
      style={{ '--card-line': `var(--source-${doc.tint})` } as CSSProperties}
      className="bg-card border-base duration-quick relative flex h-full min-h-[76px] min-w-0 flex-col rounded-surface border px-2.5 pt-2 pb-2 transition-[border-color,box-shadow] ease-out data-pointed:border-(--card-line) data-open:border-(--card-line) data-lit:border-(--card-line) data-lit:shadow-[0_0_0_1px_var(--card-line)] motion-reduce:transition-none"
    >
      {numbers.map((number) => (
        <span key={number} id={`${anchorPrefix}${number}`} className="absolute top-0 scroll-mt-24" />
      ))}
      <SourcePreviewChip
        citation={{ document: { ...doc, title } }}
        meta={metaFor(doc)}
        variant="card"
        detail="title"
        className={cn(
          'static border-0 bg-transparent p-0 shadow-none after:absolute after:inset-0 after:rounded-surface hover:bg-transparent active:transform-none',
          'focus-visible:ring-0 focus-visible:outline-none! focus-visible:after:ring-2 focus-visible:after:ring-ring',
          '[&_[title]]:text-[13px] [&_[title]]:leading-[18px] [&_[title]]:[overflow-wrap:anywhere] [&_[title]]:hyphens-auto [&_[title]]:[hyphenate-limit-chars:12_5_5]',
        )}
      />
      <span className="mt-auto flex min-h-[26px] items-center gap-1.5 pt-1.5">
        <Icon className="text-muted-foreground size-3 shrink-0" style={numbers.length > 0 ? undefined : { color: `var(--source-${doc.tint})` }} role="img" aria-label={documentTabLabel(doc, t)} />
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs tabular-nums" title={documentLocationDetail(t, doc)}>
          {location}
        </span>
        {closedNote && (
          <span className="text-muted-foreground shrink-0" title={closedNote}>
            <Lock className="size-3" aria-hidden />
            <span className="sr-only">{closedNote}</span>
          </span>
        )}
        {numbers.length > 0 && (
          <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
            {numbers.slice(0, MOST_NUMBERS).map((number) => (
              <span key={number} className={cn(MARKER_PILL, 'mx-0')} style={markerTint(doc.tint)}>
                {number}
              </span>
            ))}
            {numbers.length > MOST_NUMBERS && <span className="text-muted-foreground text-xs">+{numbers.length - MOST_NUMBERS}</span>}
          </span>
        )}
      </span>
    </div>
  )
}
