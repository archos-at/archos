'use client'

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FC } from 'react'
import { AnimatePresence, motion, motionMove, motionQuickExit, useMotionToken } from '@/components/motion'
import { HeightExpand } from '@/components/motion/height-arrival'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { ChevronRight } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { iconForTint } from '@/features/layout/components/SourceSignalChip'
import { cn } from '@/lib/utils'
import { citationNumbers, documentCardLabel, isCited, type CitedDocument } from '../lib/citations'
import { documentLocation, documentLocationDetail } from '../lib/derivation-basis'
import { documentEdition, documentShortName } from '../lib/document-names'
import { isFilePeekVisible, useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { useSeatBesideChat } from '@/features/documents/stores/seat-beside-chat'
import { lightSources, useIsSourceLit } from '../source-light'
import { markerTint, MARKER_PILL } from './marker-pill'
import { CardShelf, revealOnShelf } from './card-shelf'
import { SourcePreviewChip } from './SourcePreview'

const MOST_NUMBERS = 3

export interface TrayDocuments {
  cards: CitedDocument[]
  /** Documents read that the answer does not cite, once it stands. */
  unused: CitedDocument[]
}

/** While an answer is worked on, what it read, in the order it came; once it stands, only what it cites, in the order of its numbers. */
export function trayDocuments(documents: readonly CitedDocument[], live: boolean): TrayDocuments {
  if (live) return { cards: [...documents], unused: [] }
  return {
    cards: documents.filter(isCited).sort((a, b) => (citationNumbers(a)[0] ?? Infinity) - (citationNumbers(b)[0] ?? Infinity)),
    unused: documents.filter((document) => !isCited(document)),
  }
}

/** The documents in the order each was first seen, so a card that arrives never pushes one that stands. */
function useArrivalOrder(documents: readonly CitedDocument[]): readonly CitedDocument[] {
  const [seen, setSeen] = useState<readonly string[]>([])
  const fresh = documents.filter(({ id }) => !seen.includes(id)).map(({ id }) => id)
  if (fresh.length > 0) setSeen([...seen, ...fresh])
  return useMemo(() => [...documents].sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id)), [documents, seen])
}

const isFileOf = (file: { id: string; filename: string } | null, { storedDocumentId, fileName }: CitedDocument): boolean =>
  file !== null && (storedDocumentId ? file.id === storedDocumentId : file.filename === fileName)

const TrayCard: FC<{ document: CitedDocument; anchorPrefix: string; numbered: boolean }> = ({ document: doc, anchorPrefix, numbered }) => {
  const t = useTranslations(chatCopy)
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
      data-source-tray-card
      data-lit={lit || undefined}
      data-open={isOpen || isLent || undefined}
      data-pointed={isPointed || undefined}
      onPointerMove={() => point(true)}
      onPointerLeave={() => point(false)}
      style={{ '--card-line': `var(--source-${doc.tint})` } as CSSProperties}
      className="bg-card border-base duration-quick relative flex h-full min-h-[92px] min-w-0 flex-col rounded-surface border px-2.5 pt-2 pb-2 shadow-xs transition-[border-color,box-shadow] ease-out data-pointed:border-(--card-line) data-open:border-(--card-line) data-lit:border-(--card-line) data-lit:shadow-[0_0_0_1px_var(--card-line)] motion-reduce:transition-none"
    >
      {numbers.map((number) => (
        <span key={number} id={`${anchorPrefix}${number}`} className="absolute top-0 scroll-mt-24" />
      ))}
      <span className="text-muted-foreground mb-0.5 flex min-w-0 items-center gap-1.5 text-xs leading-4 font-medium">
        <Icon className="size-3 shrink-0" style={{ color: `var(--source-${doc.tint})` }} aria-hidden />
        <span className="truncate">{documentCardLabel(doc, title, t)}</span>
      </span>
      <SourcePreviewChip
        citation={{ document: { ...doc, title } }}
        variant="card"
        detail="title"
        className={cn(
          'static border-0 bg-transparent p-0 shadow-none after:absolute after:inset-0 after:rounded-surface hover:bg-transparent active:transform-none',
          'focus-visible:ring-0 focus-visible:after:ring-2 focus-visible:after:ring-ring',
          '[&_[title]]:text-[13px] [&_[title]]:leading-[18px] [&_[title]]:[overflow-wrap:anywhere] [&_[title]]:hyphens-auto [&_[title]]:[hyphenate-limit-chars:12_5_5]',
        )}
      />
      <span className="mt-auto flex min-h-[26px] items-center gap-2 pt-1.5">
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs tabular-nums" title={documentLocationDetail(t, doc)}>
          {location}
        </span>
        {numbers.length > 0 && (
          <span className="animate-in fade-in-0 zoom-in-75 duration-base ease-entrance flex shrink-0 items-center gap-0.5 motion-reduce:animate-none" aria-hidden>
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

/** What leaves is gone before the cards that stay close the gap. */
const LEAVE_SECONDS = 0.14
const SETTLE_STEP_SECONDS = 0.03
/** A card the settled answer brings waits until the ones that stay stand. */
const JOIN_SECONDS = 0.44

const CARD = 'w-37 shrink-0 snap-start'

/** The sources an answer stands on, as cards of one size: they arrive while it reads, and what it does not cite steps aside, one press away. */
export const SourceTray: FC<{
  documents: readonly CitedDocument[]
  anchorPrefix: string
  live: boolean
}> = ({ documents, anchorPrefix, live }) => {
  const t = useTranslations(chatCopy)
  const arrived = useArrivalOrder(documents)
  const { cards, unused } = useMemo(() => trayDocuments(arrived, live), [arrived, live])
  const order = cards.map(({ id }) => id).join('|')
  const [showsUnused, setShowsUnused] = useState(false)
  const unusedId = useId()
  const move = useMotionToken(motionMove)
  const leave = useMotionToken({ ...motionQuickExit, duration: LEAVE_SECONDS })
  const waits = move.duration === 0 ? 0 : LEAVE_SECONDS
  const edges = { previousLabel: t('sourceTray.previous'), nextLabel: t('sourceTray.next') }
  return (
    <div className="flex flex-col gap-2 px-2.5 pb-2.5" data-testid="source-tray">
      <CardShelf label={t('answerSources.ariaLabel')} count={cards.length} {...edges}>
        <AnimatePresence mode="popLayout" initial={live}>
          {cards.map((doc, index) => (
            <motion.li
              key={doc.id}
              layout="position"
              layoutDependency={order}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: live ? move : { ...move, delay: waits && JOIN_SECONDS } }}
              exit={{ opacity: 0, transition: leave }}
              transition={live ? move : { ...move, delay: waits && waits + index * SETTLE_STEP_SECONDS }}
              className={CARD}
            >
              <TrayCard document={doc} anchorPrefix={anchorPrefix} numbered={!live} />
            </motion.li>
          ))}
        </AnimatePresence>
      </CardShelf>
      {live ? (
        <span className="text-muted-foreground px-1.5 text-xs leading-5 tabular-nums pointer-coarse:leading-11">{t('sourceTray.read', { count: cards.length })}</span>
      ) : (
        unused.length > 0 && (
          <>
            <button
              type="button"
              data-attr="source-tray-rest"
              data-testid="source-tray-rest"
              aria-expanded={showsUnused}
              aria-controls={unusedId}
              onClick={() => setShowsUnused(!showsUnused)}
              className={cn(
                'text-muted-foreground hover:text-foreground duration-quick animate-in fade-in-0 inline-flex items-center gap-1 self-start rounded-control px-1.5 text-xs leading-5 tabular-nums transition-colors ease-out motion-reduce:animate-none pointer-coarse:min-h-11',
                FOCUS_RING_INSET,
              )}
            >
              {t('sourceTray.unused', { count: unused.length })}
              <ChevronRight aria-hidden className={cn('duration-quick size-3 transition-transform ease-out motion-reduce:transition-none', showsUnused && 'rotate-90')} />
            </button>
            <div id={unusedId} inert={!showsUnused} className={cn('-mx-2.5 px-2.5', !showsUnused && '-mt-2')}>
              <HeightExpand open={showsUnused} className="-mx-2.5 px-2.5">
                <CardShelf label={t('sourceTray.unused', { count: unused.length })} count={unused.length} {...edges}>
                  {unused.map((doc) => (
                    <li key={doc.id} className={CARD}>
                      <TrayCard document={doc} anchorPrefix={anchorPrefix} numbered={false} />
                    </li>
                  ))}
                </CardShelf>
              </HeightExpand>
            </div>
          </>
        )
      )}
    </div>
  )
}
