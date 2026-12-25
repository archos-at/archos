'use client'

import { useId, useMemo, useRef, useState, type CSSProperties, type FC } from 'react'
import { AnimatePresence, motion, motionMove, motionQuickExit, useMotionToken } from '@/components/motion'
import { HeightExpand } from '@/components/motion/height-arrival'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { ChevronRight } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { iconForTint } from '@/features/layout/components/SourceSignalChip'
import { cn } from '@/lib/utils'
import { citationNumbers, documentTabLabel, isCited, type CitedDocument } from '../lib/citations'
import { documentLocation, documentLocationDetail } from '../lib/derivation-basis'
import { documentEdition, documentShortName } from '../lib/document-names'
import { isFilePeekVisible, useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { useElementSize } from '@/features/documents/hooks/use-element-size'
import { lightSources, useIsSourceLit } from '../source-light'
import { markerTint, MARKER_PILL } from './marker-pill'
import { SourcePreviewChip } from './SourcePreview'

const CARD_LEAST_PX = 148
const CARD_GAP_PX = 8
const MOST_ROWS = 2
const COLUMNS_UNMEASURED = 4
const MOST_NUMBERS = 3

export interface TrayDocuments {
  cards: CitedDocument[]
  /** Documents beyond the ones with a card: read ones while it reads, cited ones once it stands. */
  more: CitedDocument[]
  /** Documents read that the answer does not cite, once it stands. */
  unused: CitedDocument[]
}

/** While an answer is worked on, one row of what it read, in the order it came; once it stands, only what it cites, in the order of its numbers. */
export function trayDocuments(documents: readonly CitedDocument[], live: boolean, columns: number): TrayDocuments {
  if (live) return { cards: documents.slice(0, columns), more: documents.slice(columns), unused: [] }
  const cited = documents
    .filter(isCited)
    .sort((a, b) => (citationNumbers(a)[0] ?? Infinity) - (citationNumbers(b)[0] ?? Infinity))
  const room = columns * MOST_ROWS
  return {
    cards: cited.slice(0, room),
    more: cited.slice(room),
    unused: documents.filter((document) => !isCited(document)),
  }
}

const columnsIn = (width: number): number => Math.max(1, Math.floor((width + CARD_GAP_PX) / (CARD_LEAST_PX + CARD_GAP_PX)))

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
  const [isPointed, setPointed] = useState(false)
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
      data-source-tray-card
      data-lit={lit || undefined}
      data-open={isOpen || undefined}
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
        <span className="truncate">{documentTabLabel(doc, t)}</span>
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

const TrayCards: FC<{ documents: readonly CitedDocument[]; columns: number; anchorPrefix: string; numbered: boolean; label: string }> = ({
  documents,
  columns,
  anchorPrefix,
  numbered,
  label,
}) => (
  <ul aria-label={label} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
    {documents.map((document) => (
      <li key={document.id} className="min-w-0">
        <TrayCard document={document} anchorPrefix={anchorPrefix} numbered={numbered} />
      </li>
    ))}
  </ul>
)

/** The sources an answer stands on, as cards of one size: they arrive while it reads, and what it does not cite steps aside, one press away. */
export const SourceTray: FC<{
  documents: readonly CitedDocument[]
  anchorPrefix: string
  live: boolean
}> = ({ documents, anchorPrefix, live }) => {
  const t = useTranslations(chatCopy)
  const list = useRef<HTMLUListElement | null>(null)
  const { width } = useElementSize(list)
  const columns = width > 0 ? columnsIn(width) : COLUMNS_UNMEASURED
  const arrived = useArrivalOrder(documents)
  const { cards, more, unused } = useMemo(() => trayDocuments(arrived, live, columns), [arrived, live, columns])
  const order = cards.map(({ id }) => id).join('|')
  const [showsRest, setShowsRest] = useState(false)
  const restId = useId()
  const move = useMotionToken(motionMove)
  const leave = useMotionToken({ ...motionQuickExit, duration: LEAVE_SECONDS })
  const waits = move.duration === 0 ? 0 : LEAVE_SECONDS
  const rest = [
    more.length > 0 ? t(live ? 'sourceTray.moreRead' : 'sourceTray.more', { count: more.length }) : null,
    unused.length > 0 ? t('sourceTray.unused', { count: unused.length }) : null,
  ].filter((part) => part !== null)
  return (
    <div className="flex flex-col gap-2 px-2.5 pb-2.5" data-testid="source-tray">
      <ul
        ref={list}
        aria-label={t('answerSources.ariaLabel')}
        className="relative grid gap-2"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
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
              className="min-w-0"
            >
              <TrayCard document={doc} anchorPrefix={anchorPrefix} numbered={!live} />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {rest.length > 0 &&
        (live ? (
          <span className="text-muted-foreground px-1.5 text-xs leading-5 tabular-nums">{rest.join(' · ')}</span>
        ) : (
          <>
            <button
              type="button"
              data-attr="source-tray-rest"
              data-testid="source-tray-rest"
              aria-expanded={showsRest}
              aria-controls={restId}
              onClick={() => setShowsRest(!showsRest)}
              className={cn(
                'text-muted-foreground hover:text-foreground duration-quick animate-in fade-in-0 inline-flex items-center gap-1 self-start rounded-control px-1.5 text-xs leading-5 tabular-nums transition-colors ease-out motion-reduce:animate-none pointer-coarse:min-h-11',
                FOCUS_RING_INSET,
              )}
            >
              {rest.join(' · ')}
              <ChevronRight aria-hidden className={cn('duration-quick size-3 transition-transform ease-out motion-reduce:transition-none', showsRest && 'rotate-90')} />
            </button>
            <div id={restId} inert={!showsRest} className={cn(!showsRest && '-mt-2')}>
              <HeightExpand open={showsRest}>
                <div className="flex flex-col gap-2">
                  {more.length > 0 && (
                    <TrayCards documents={more} columns={columns} anchorPrefix={anchorPrefix} numbered label={t('sourceTray.more', { count: more.length })} />
                  )}
                  {unused.length > 0 && (
                    <TrayCards documents={unused} columns={columns} anchorPrefix={anchorPrefix} numbered={false} label={t('sourceTray.unused', { count: unused.length })} />
                  )}
                </div>
              </HeightExpand>
            </div>
          </>
        ))}
    </div>
  )
}
