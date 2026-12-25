'use client'

import { useEffect, useState, type JSX, type RefObject } from 'react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview, ReviewDraft } from '../../../hooks/use-document-review'
import type { PageSize } from '../../../hooks/use-sheet-tape'
import type { ReviewCalibration } from '../../../hooks/use-review-calibration'
import { fileViewOf, type FileViewState } from '../../../lib/file-view-machine'
import { entriesAt, type MenuEntry, type MenuFacts } from '../../../lib/file-view-menu'
import { focusBack } from '../../../lib/menu-focus'
import type { ReviewSpot } from '../../../lib/open-review'
import { nextStepOf } from '../../../lib/review-balls'
import { at, pointIn } from '../../../lib/review-overlay-geometry'
import type { ItemActions } from '../document-review/item-actions'
import { measuredValue } from '../measure/measured-note'
import { SheetMenuLines } from './sheet-menu-lines'

/** What lies under a spot on a drawing, as the sheet has read it. */
export interface SpotFacts {
  room: { title: string; keep: (() => void) | null } | null
  countAlike: (() => void) | null
}

/** What an open file adds: the state its menu follows, the tool's own steps, and the file's actions, last as under ⋯. */
export interface SheetMenuView {
  state: FileViewState
  measures: boolean
  takesRooms: boolean
  checkScale: (() => void) | null
  stop: () => void
  file: readonly ActionMenuEntry[]
}

export interface SheetMenuHost {
  items: ItemActions
  copyLink: (spot: ReviewSpot) => void
  spotAt?: (page: number, at: PagePoint, size: PageSize) => SpotFacts
  agent: {
    ask: ((place: ReviewDraft) => void) | null
    delegate: ((annotation: AnnotationView) => Promise<unknown>) | null
  }
  view?: SheetMenuView
  keys?: Partial<Record<MenuEntry, string>>
}

export type MeasureFrom = (at: PagePoint, size: PageSize, mode?: 'drawn' | 'room') => void

export interface MenuSpot {
  page: number
  x: number
  y: number
  annotationId: string | null
}

/** A right-click on the page: on a pin it names that item, anywhere else the paper. */
export function useMenuSpot(
  layer: RefObject<HTMLDivElement | null>,
  page: number,
  review: DocumentReview,
  enabled: boolean
): { spot: MenuSpot | null; setSpot: (spot: MenuSpot | null) => void; measureFrom: MeasureFrom } {
  const [spot, setSpot] = useState<MenuSpot | null>(null)
  const [pending, setPending] = useState<{ at: PagePoint; size: PageSize } | null>(null)
  const { hover } = review
  useEffect(() => {
    const sheet = layer.current?.parentElement?.parentElement
    if (!sheet || !enabled) return
    const open = (event: MouseEvent) => {
      const point = pointIn(sheet, event)
      if (!point) return
      event.preventDefault()
      const pin = event.target instanceof Element ? event.target.closest('[data-annotation-id]') : null
      hover(null)
      setSpot({ page, ...point, annotationId: pin?.getAttribute('data-annotation-id') ?? null })
    }
    sheet.addEventListener('contextmenu', open)
    return () => sheet.removeEventListener('contextmenu', open)
  }, [layer, page, enabled, hover])
  const { tool, tape } = review
  useEffect(() => {
    if (!pending || tool !== 'measure' || !tape.active) return
    setPending(null)
    tape.add(page, pending.at, pending.size)
  }, [pending, tool, tape, page])
  return {
    spot,
    setSpot,
    measureFrom: (point, size, mode = 'drawn') => {
      tape.setMode(mode)
      review.setTool('measure')
      setPending({ at: point, size })
    },
  }
}

const LOOKING: FileViewState = { tool: null, wait: null, layers: [] }

export function reviewMenuView(review: DocumentReview, calibration: ReviewCalibration, page: number): SheetMenuView {
  const { tape } = review
  const selected = { frame: false, annotation: review.selectedId !== null, room: false, place: false }
  return {
    state: fileViewOf({ tool: review.tool, tape, draft: review.draft, scale: calibration, unscaled: tape.unscaled(tape.page ?? page), frameHeld: false, selected }),
    measures: tape.available,
    takesRooms: false,
    checkScale: null,
    stop: () => review.setTool('select'),
    file: [],
  }
}

export function menuFactsAt(review: DocumentReview, host: SheetMenuHost, annotation: AnnotationView | null, spot: SpotFacts | null, page: number, measured: string | null): MenuFacts {
  const editable = annotation !== null && annotation.canEdit && isLive(annotation) && annotation.kind !== 'change'
  return {
    annotate: review.canAnnotate,
    measure: host.view ? host.view.measures : review.tape.available,
    ask: host.agent.ask !== null,
    keepRoom: Boolean(spot?.room?.keep),
    countAlike: Boolean(spot?.countAlike),
    copySpot: true,
    takeRoom: Boolean(host.view?.takesRooms) && !review.tape.unscaled(page),
    checkScale: Boolean(host.view?.checkScale),
    step: annotation !== null && nextStepOf(annotation, { me: review.me, canDecide: review.canAnnotate }) !== null,
    editable,
    guests: (review.round.review?.people ?? []).some((person) => person.external),
    delegate: host.agent.delegate !== null,
    deletable: annotation !== null && (annotation.canDelete || (annotation.status === 'proposed' && annotation.canEdit)),
    finish: review.tape.canFinish,
    close: review.tape.canClose,
    asNote: review.canAnnotate && measured !== null && review.tape.page === page,
    file: (host.view?.file.length ?? 0) > 0,
  }
}

export function SheetMenu({
  spot,
  review,
  host,
  size,
  onClose,
  onOpen,
  onMeasureFrom,
}: {
  spot: MenuSpot
  review: DocumentReview
  host: SheetMenuHost
  size: PageSize
  onClose: () => void
  onOpen: (annotationId: string) => void
  onMeasureFrom: MeasureFrom
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [before] = useState(() => document.activeElement)
  const annotation = spot.annotationId ? (review.annotations.find((item) => item.id === spot.annotationId) ?? null) : null
  const facts = annotation ? null : (host.spotAt?.(spot.page, [spot.x, spot.y], size) ?? null)
  const measured = measuredValue(review.tape, t, locale)
  const lines = entriesAt(host.view?.state ?? LOOKING, annotation ? 'mark' : 'spot', menuFactsAt(review, host, annotation, facts, spot.page, measured))
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute size-px" style={at(spot.x, spot.y)} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        className="w-72"
        data-testid="review-sheet-menu"
        onCloseAutoFocus={focusBack(before)}
        onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
      >
        <SheetMenuLines
          lines={lines}
          spot={spot}
          review={review}
          host={host}
          size={size}
          annotation={annotation}
          room={facts?.room ?? null}
          countAlike={facts?.countAlike ?? null}
          measured={measured}
          onOpen={onOpen}
          onMeasureFrom={onMeasureFrom}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
