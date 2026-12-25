'use client'

import type { JSX, ReactNode } from 'react'
import { toast } from 'sonner'
import {
  Check,
  CornerDownLeft,
  Hash,
  Link2,
  MessageSquarePlus,
  Pentagon,
  Ruler,
  Scaling,
  SquareDashed,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { AgentGlyph } from '@/components/ui/agent-glyph'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { PageSize } from '../../../hooks/use-sheet-tape'
import type { MenuEntry, MenuHeading, MenuLine } from '../../../lib/file-view-menu'
import { nextStepOf } from '../../../lib/review-balls'
import { FileSubmenu } from '../../document-actions/file-submenu'
import { MarkSubmenu } from './mark-submenu'
import { measuredNote } from '../measure/measured-note'
import { reviewToast } from '../review-toaster'
import type { MeasureFrom, MenuSpot, SheetMenuHost, SpotFacts } from './sheet-menu'
import { markRef } from '../../../lib/mark-ref'
import { isChange } from '../../../lib/review-balls'

export interface Act {
  icon: ReactNode
  label: string
  onSelect: () => void
  destructive?: boolean
}

interface LinesProps {
  lines: readonly MenuLine[]
  spot: MenuSpot
  review: DocumentReview
  host: SheetMenuHost
  size: PageSize
  annotation: AnnotationView | null
  room: SpotFacts['room']
  countAlike: SpotFacts['countAlike']
  measured: string | null
  onOpen: (annotationId: string) => void
  onMeasureFrom: MeasureFrom
  extra?: Partial<Record<MenuEntry, Act>>
}

const TEST_IDS: Partial<Record<MenuEntry, string>> = {
  annotateHere: 'sheet-menu-annotate',
  measureFrom: 'sheet-menu-measure',
  ask: 'sheet-menu-ask',
  keepRoom: 'sheet-menu-keep-room',
  countAlike: 'sheet-menu-count',
  copySpot: 'sheet-menu-link',
  open: 'sheet-menu-open',
  nextStep: 'sheet-menu-step',
  delegate: 'sheet-menu-delegate',
  delete: 'sheet-menu-delete',
}

const testIdOf = (entry: MenuEntry): string => TEST_IDS[entry] ?? `sheet-menu-${entry.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`

function useHeadings({ spot, annotation, room }: LinesProps): Partial<Record<MenuHeading, string>> {
  const t = useTranslations(filesCopy)
  return {
    place: room ? t('review.onPage', { name: room.title, page: spot.page }) : t('review.page', { page: spot.page }),
    mark: annotation ? (isChange(annotation) ? String(markRef(annotation)) : t('review.pinLabelIssue', { number: annotation.number })) : undefined,
    measure: t('review.measure.label'),
    annotate: t('preview.drawingTools.annotate'),
    ask: t('preview.drawingTools.ask'),
    draft: t('review.draftCard'),
  }
}

function useActs({ spot, review, host, size, annotation, room, countAlike, measured, onOpen, onMeasureFrom }: LinesProps): Partial<Record<MenuEntry, Act>> {
  const t = useTranslations(filesCopy)
  const common = useTranslations(commonCopy)
  const { tape } = review
  const point = [spot.x, spot.y] as const
  const here = { page: spot.page, shape: 'point' as const, x: spot.x, y: spot.y, w: null, h: null }
  const step = annotation ? nextStepOf(annotation, { me: review.me, canDecide: review.canAnnotate }) : null
  const view = host.view
  const failed = () => toast.error(t('review.actionFailed'), reviewToast())
  return {
    annotateHere: { icon: <MessageSquarePlus />, label: t('review.menu.annotateHere'), onSelect: () => {
        review.select(null)
        review.setDraft(here)
      },
    },
    measureFrom: { icon: <Ruler />, label: t('review.menu.measureFrom'), onSelect: () => onMeasureFrom([...point], size) },
    ask: { icon: <AgentGlyph className="size-4" />, label: t('review.menu.ask'), onSelect: () => host.agent.ask?.(here) },
    keepRoom: { icon: <SquareDashed />, label: t('review.menu.addToMeasurements'), onSelect: () => room?.keep?.() },
    countAlike: { icon: <Hash />, label: t('review.menu.countAlike'), onSelect: () => countAlike?.() },
    copySpot: { icon: <Link2 />, label: t('review.menu.copySpot'), onSelect: () => host.copyLink({ page: spot.page, x: spot.x, y: spot.y }) },
    open: { icon: <CornerDownLeft />, label: t('review.menu.open'), onSelect: () => annotation && onOpen(annotation.id) },
    nextStep: { icon: <Check />, label: step ? t('review.menu.nextStep', { step: t(`review.menu.step.${step}`) }) : '', onSelect: () => annotation && host.items.takeStep(annotation) },
    delegate: {
      icon: annotation?.delegatedBy ? <Undo2 /> : <AgentGlyph className="size-4" />,
      label: annotation?.delegatedBy ? t('review.takeBackFromAgent') : t('review.menu.delegate'),
      onSelect: () => annotation && void host.agent.delegate?.(annotation).catch(failed),
    },
    delete: { icon: <Trash2 />, label: t('review.delete'), destructive: true, onSelect: () => annotation && host.items.remove(annotation) },
    takeRoom: { icon: <SquareDashed />, label: t('preview.drawingTools.takeRoom'), onSelect: () => onMeasureFrom([...point], size, 'room') },
    checkScale: { icon: <Scaling />, label: t('review.measure.checkScale'), onSelect: () => view?.checkScale?.() },
    stopMeasuring: { icon: <Ruler />, label: t('review.measure.exit'), onSelect: () => view?.stop() },
    finish: { icon: <Check />, label: t('review.measure.finish'), onSelect: tape.finish },
    closeArea: { icon: <Pentagon />, label: t('review.measure.closeArea'), onSelect: tape.close },
    undoPoint: { icon: <Undo2 />, label: t('review.measure.undoPoint'), onSelect: tape.undo },
    discardMeasure: { icon: <X />, label: t('review.measure.discardMeasured'), onSelect: tape.clear },
    asNote: {
      icon: <MessageSquarePlus />,
      label: t('review.measure.asNote'),
      onSelect: () => {
        if (!measured) return
        review.setDraft(measuredNote(tape, size, measured))
        tape.clear()
      },
    },
    cancel: { icon: <X />, label: common('actions.cancel'), onSelect: () => view?.stop() },
    discardDraft: { icon: <X />, label: t('review.discardDraft'), onSelect: () => review.setDraft(null) },
  }
}

export function SheetMenuLines(props: LinesProps): JSX.Element {
  const headings = useHeadings(props)
  const acts = { ...useActs(props), ...props.extra }
  return (
    <>
      {props.lines.map((line, index) => {
        if (line === 'separator') return <DropdownMenuSeparator key={`separator-${index}`} />
        if (line === 'file') return <FileSubmenu key="file" entries={props.host.view?.file ?? []} />
        if ('heading' in line) {
          return (
            <DropdownMenuLabel key={`heading-${line.heading}`} className="text-muted-foreground truncate text-xs font-medium" data-testid="sheet-menu-heading">
              {headings[line.heading]}
            </DropdownMenuLabel>
          )
        }
        if (line.entry === 'assignee' || line.entry === 'due' || line.entry === 'visibleTo') {
          return props.annotation ? <MarkSubmenu key={line.entry} entry={line.entry} annotation={props.annotation} review={props.review} /> : null
        }
        const act = acts[line.entry]
        if (!act) return null
        const key = props.host.keys?.[line.entry] ?? line.key
        return (
          <DropdownMenuItem
            key={line.entry}
            disabled={line.off}
            onSelect={act.onSelect}
            variant={act.destructive ? 'destructive' : 'default'}
            data-testid={testIdOf(line.entry)}
            data-attr={testIdOf(line.entry)}
          >
            <span aria-hidden className="contents">
              {act.icon}
            </span>
            {act.label}
            {key && <DropdownMenuShortcut>{key}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        )
      })}
    </>
  )
}
