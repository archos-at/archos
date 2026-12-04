'use client'

import { useEffect, useState, type JSX, type ReactNode, type RefObject } from 'react'
import { CalendarDays, Check, CornerDownLeft, Eye, Hash, Link2, MessageSquarePlus, Ruler, SquareDashed, Trash2, Undo2, User } from 'lucide-react'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import { isLive, SHARED_WITH_ALL, type AnnotationView } from '@/lib/annotations/types'
import { localCalendarDay } from '@/lib/format'
import { useDocumentAssignees } from '../../../hooks/use-document-assignees'
import type { DocumentReview, ReviewDraft } from '../../../hooks/use-document-review'
import type { PageSize } from '../../../hooks/use-sheet-tape'
import type { ReviewSpot } from '../../../lib/open-review'
import { nextStepOf } from '../../../lib/review-balls'
import { at, pointIn } from '../../../lib/review-overlay-geometry'
import type { ItemActions } from '../document-review/item-actions'

/** What lies under a spot on a drawing, as the sheet has read it. */
export interface SpotFacts {
  room: { title: string; keep: (() => void) | null } | null
  countAlike: (() => void) | null
}

export interface SheetMenuHost {
  items: ItemActions
  copyLink: (spot: ReviewSpot) => void
  spotAt?: (page: number, at: PagePoint, size: PageSize) => SpotFacts
  agent: {
    ask: ((place: ReviewDraft) => void) | null
    delegate: ((annotation: AnnotationView) => Promise<unknown>) | null
  }
}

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
): { spot: MenuSpot | null; setSpot: (spot: MenuSpot | null) => void; measureFrom: (at: PagePoint, size: PageSize) => void } {
  const [spot, setSpot] = useState<MenuSpot | null>(null)
  const [pending, setPending] = useState<{ at: PagePoint; size: PageSize } | null>(null)
  useEffect(() => {
    const sheet = layer.current?.parentElement?.parentElement
    if (!sheet || !enabled) return
    const open = (event: MouseEvent) => {
      const point = pointIn(sheet, event)
      if (!point) return
      event.preventDefault()
      const pin = event.target instanceof Element ? event.target.closest('[data-annotation-id]') : null
      setSpot({ page, ...point, annotationId: pin?.getAttribute('data-annotation-id') ?? null })
    }
    sheet.addEventListener('contextmenu', open)
    return () => sheet.removeEventListener('contextmenu', open)
  }, [layer, page, enabled])
  const { tool, tape } = review
  useEffect(() => {
    if (!pending || tool !== 'measure' || !tape.active) return
    setPending(null)
    tape.add(page, pending.at, pending.size)
  }, [pending, tool, tape, page])
  return {
    spot,
    setSpot,
    measureFrom: (point, size) => {
      tape.setMode('distance')
      review.setTool('measure')
      setPending({ at: point, size })
    },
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
  onMeasureFrom: (at: PagePoint, size: PageSize) => void
}): JSX.Element {
  const annotation = spot.annotationId ? (review.annotations.find((item) => item.id === spot.annotationId) ?? null) : null
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute size-px" style={at(spot.x, spot.y)} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" sideOffset={2} className="w-64" data-testid="review-sheet-menu">
        {annotation ? (
          <ItemEntries annotation={annotation} review={review} host={host} onOpen={onOpen} />
        ) : (
          <PaperEntries spot={spot} review={review} host={host} size={size} onMeasureFrom={onMeasureFrom} />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Entry({
  icon,
  label,
  shortcut,
  onSelect,
  testId,
  destructive = false,
}: {
  icon: ReactNode
  label: string
  shortcut?: string
  onSelect: () => void
  testId: string
  destructive?: boolean
}): JSX.Element {
  return (
    <DropdownMenuItem onSelect={onSelect} variant={destructive ? 'destructive' : 'default'} data-testid={testId} data-attr={testId}>
      {icon}
      {label}
      {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  )
}

function PaperEntries({
  spot,
  review,
  host,
  size,
  onMeasureFrom,
}: {
  spot: MenuSpot
  review: DocumentReview
  host: SheetMenuHost
  size: PageSize
  onMeasureFrom: (at: PagePoint, size: PageSize) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const point: PagePoint = [spot.x, spot.y]
  const here = { page: spot.page, shape: 'point' as const, x: spot.x, y: spot.y, w: null, h: null }
  const facts = host.spotAt?.(spot.page, point, size) ?? null
  return (
    <>
      {review.canAnnotate && (
        <Entry
          icon={<MessageSquarePlus aria-hidden />}
          label={t('review.menu.annotateHere')}
          shortcut="C"
          testId="sheet-menu-annotate"
          onSelect={() => {
            review.select(null)
            review.setDraft(here)
          }}
        />
      )}
      {review.tape.available && (
        <Entry icon={<Ruler aria-hidden />} label={t('review.menu.measureFrom')} shortcut="M" testId="sheet-menu-measure" onSelect={() => onMeasureFrom(point, size)} />
      )}
      {host.agent.ask && (
        <Entry icon={<AgentGlyph className="size-4" aria-hidden />} label={t('review.menu.askHere')} shortcut="A" testId="sheet-menu-ask" onSelect={() => host.agent.ask?.(here)} />
      )}
      {facts?.room && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">{facts.room.title}</DropdownMenuLabel>
          {facts.room.keep && <Entry icon={<SquareDashed aria-hidden />} label={t('review.menu.addToMeasurements')} testId="sheet-menu-keep-room" onSelect={facts.room.keep} />}
        </>
      )}
      {facts?.countAlike && (
        <>
          <DropdownMenuSeparator />
          <Entry icon={<Hash aria-hidden />} label={t('review.menu.countAlike')} testId="sheet-menu-count" onSelect={facts.countAlike} />
        </>
      )}
      <DropdownMenuSeparator />
      <Entry icon={<Link2 aria-hidden />} label={t('review.menu.copySpot')} testId="sheet-menu-link" onSelect={() => host.copyLink({ page: spot.page, x: spot.x, y: spot.y })} />
    </>
  )
}

const dayAfter = (days: number): string => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return localCalendarDay(date)
}

function ItemEntries({
  annotation,
  review,
  host,
  onOpen,
}: {
  annotation: AnnotationView
  review: DocumentReview
  host: SheetMenuHost
  onOpen: (annotationId: string) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const editable = annotation.canEdit && isLive(annotation) && annotation.kind !== 'change'
  const [assignees] = useDocumentAssignees(review.documentId, editable)
  const step = nextStepOf(annotation, { me: review.me, canDecide: review.canAnnotate })
  const guests = (review.round.review?.people ?? []).filter((person) => person.external)
  const shared = annotation.sharedWith ?? []
  const update = (changes: Parameters<DocumentReview['update']>[1]) => void review.update(annotation.id, changes).catch(() => undefined)
  const days = { today: dayAfter(0), tomorrow: dayAfter(1), nextWeek: dayAfter(7) }
  const deletable = annotation.canDelete || (annotation.status === 'proposed' && annotation.canEdit)
  return (
    <>
      <Entry icon={<CornerDownLeft aria-hidden />} label={t('review.menu.open')} shortcut="↵" testId="sheet-menu-open" onSelect={() => onOpen(annotation.id)} />
      {step && (
        <Entry
          icon={<Check aria-hidden />}
          label={t('review.menu.nextStep', { step: t(`review.menu.step.${step}`) })}
          shortcut="E"
          testId="sheet-menu-step"
          onSelect={() => host.items.takeStep(annotation)}
        />
      )}
      {editable && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger data-attr="sheet-menu-assignee">
              <User aria-hidden />
              {t('review.menu.assignee')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-56">
              <DropdownMenuRadioGroup value={annotation.assigneeUserId ?? ''} onValueChange={(value) => update({ assigneeUserId: value || null })}>
                <DropdownMenuRadioItem value="">{t('review.menu.nobody')}</DropdownMenuRadioItem>
                {assignees.map((person) => (
                  <DropdownMenuRadioItem key={person.userId} value={person.userId}>
                    {person.name ?? person.email ?? person.userId}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger data-attr="sheet-menu-due">
              <CalendarDays aria-hidden />
              {t('review.menu.due')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-48">
              <DropdownMenuRadioGroup value={annotation.dueOn ?? ''} onValueChange={(value) => update({ dueOn: value || null })}>
                <DropdownMenuRadioItem value={days.today}>{t('review.menu.today')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value={days.tomorrow}>{t('review.menu.tomorrow')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value={days.nextWeek}>{t('review.menu.nextWeek')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="">{t('review.menu.noDue')}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {guests.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger data-attr="sheet-menu-visible">
                <Eye aria-hidden />
                {t('review.menu.visibleTo')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56">
                {guests.map((guest) => {
                  const on = shared.includes(SHARED_WITH_ALL) || shared.includes(guest.personId)
                  const current = shared.includes(SHARED_WITH_ALL) ? guests.map((each) => each.personId) : shared
                  return (
                    <DropdownMenuCheckboxItem
                      key={guest.personId}
                      checked={on}
                      onSelect={(event) => event.preventDefault()}
                      onCheckedChange={(checked) =>
                        update({ sharedWith: checked ? [...new Set([...current, guest.personId])] : current.filter((id) => id !== guest.personId) })
                      }
                    >
                      {guest.label ? `${guest.name} · ${guest.label}` : guest.name}
                    </DropdownMenuCheckboxItem>
                  )
                })}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
        </>
      )}
      {(host.agent.delegate && editable) || deletable ? <DropdownMenuSeparator /> : null}
      {host.agent.delegate && editable && (
        <Entry
          icon={annotation.delegatedBy ? <Undo2 aria-hidden /> : <AgentGlyph className="size-4" aria-hidden />}
          label={annotation.delegatedBy ? t('review.takeBackFromAgent') : t('review.menu.delegate')}
          testId="sheet-menu-delegate"
          onSelect={() => void host.agent.delegate?.(annotation).catch(() => undefined)}
        />
      )}
      {deletable && (
        <Entry icon={<Trash2 aria-hidden />} label={t('review.delete')} shortcut="Del" testId="sheet-menu-delete" destructive onSelect={() => host.items.remove(annotation)} />
      )}
    </>
  )
}
