'use client'

import { memo, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useBackCloses } from '@/hooks/use-back-closes'
import { paperInk } from '@/components/ui/avatar-identity'
import { COMMENT_PIN_ON_POINT, CommentPin } from '@/components/ui/comment-pin'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isAgentKind } from '@/lib/agent-kind'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import { foundByAgent, waitsOn } from '../../../lib/review-balls'
import { cn } from '@/lib/utils'
import type { RoomPeerState } from '../../../hooks/use-document-room'
import { titleOf } from '../../../lib/item-title'
import { pinStacks } from '../../../lib/pin-stacks'
import { at, box } from '../../../lib/review-overlay-geometry'
import { pinLabel } from '../../../lib/review-pin-label'
import type { TagLayout, TagSpot } from '../../../lib/plan-tag-layout'
import { clipOf, tipInside, type TipPlace } from '../../../lib/tip-inside'
import { useAgentByline } from '../agent-attribution'
import { FINDING_STROKE, FindingGlyph, HATCH } from '../finding-look'
import { ballOfCard, type Side } from '../thread-card/ball-line'
import { ChangeBeforeOutline } from '../revision-changes/change-before-outline'
import { ledAt, TagLeader, tipTowards } from './tag-leader'
import { markRef, pinFace } from '../../../lib/mark-ref'

export function markInk(annotation: Pick<AnnotationView, 'authorKind' | 'createdBy'> & { acceptedBy?: string | null }): string {
  if (!isAgentKind(annotation.authorKind)) return paperInk(annotation.createdBy)
  return annotation.acceptedBy ? paperInk(annotation.acceptedBy) : 'var(--paper-ink)'
}

const ledSpot = (spot: TagSpot | null | undefined): (TagSpot & { end: NonNullable<TagSpot['end']> }) | null =>
  spot?.end ? { ...spot, end: spot.end } : null

export const PageMarks = memo(function PageMarks({
  marks,
  ghost = false,
  inFocus = null,
  unread,
  focused,
  selectedId,
  covered = false,
  hoveredId,
  selections,
  readerId = null,
  canDecide = false,
  size = null,
  tags = null,
  quiet = false,
  onPin,
  onHover,
}: {
  marks: readonly AnnotationView[]
  size?: { width: number; height: number } | null
  tags?: TagLayout | null
  quiet?: boolean
  ghost?: boolean
  /** What the list narrows to (someone else's group, or the changes lens); every other pin is a dot. */
  inFocus?: ReadonlySet<string> | null
  unread: ReadonlySet<string>
  focused: boolean
  selectedId: string | null
  covered?: boolean
  hoveredId: string | null
  selections: Map<string, RoomPeerState[]>
  /** Whose pins fill: the reader's own tasks, and the agent's proposals when the reader may decide them. */
  readerId?: string | null
  canDecide?: boolean
  onPin: (annotationId: string, byKeyboard: boolean) => void
  onHover: (annotationId: string | null) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const byline = useAgentByline()
  const apart = new Set([selectedId, hoveredId].filter((id): id is string => id !== null))
  const { stacks, stacked } = ghost || !size ? { stacks: [], stacked: new Set<string>() } : pinStacks(marks, size, apart)
  return (
    <>
      {stacks.map((stack) => (
        <PinStack
          key={stack[0].id}
          marks={stack}
          spot={tags?.get(stack[0].id) ?? null}
          quiet={quiet}
          unread={unread}
          reader={{ me: readerId, canDecide }}
          onPin={onPin}
        />
      ))}
      {marks.map((annotation) => {
        const active = annotation.id === selectedId || annotation.id === hoveredId
        const ink = markInk(annotation)
        const proposed = annotation.status === 'proposed'
        const found = foundByAgent(annotation)
        const agentLine =
          isAgentKind(annotation.authorKind) ? byline(annotation.createdByName, { proposal: proposed }) : undefined
        const done = !isLive(annotation)
        const forYou = !ghost && waitsOn(annotation, { me: readerId, canDecide })
        const outside = inFocus !== null && !inFocus.has(annotation.id) && annotation.id !== selectedId
        const openBy = selections.get(annotation.id)
        const finding = annotation.finding ?? null
        const tint = active ? `color-mix(in oklch, ${ink} 9%, transparent)` : 'transparent'
        const led = outside ? null : ledSpot(tags?.get(annotation.id))
        const hush = quiet && annotation.id !== selectedId
        return (
          <div key={annotation.id} className={cn('contents', active && '[&>*]:z-20')}>
            {!ghost && active && <ChangeBeforeOutline annotation={annotation} ink={ink} />}
            {annotation.shape === 'region' && annotation.w && annotation.h && (
              <span
                data-testid="review-region"
                data-finding={finding ?? undefined}
                aria-hidden
                className={cn(
                  'absolute rounded-[2px] mix-blend-multiply transition-[background-color,opacity] duration-quick ease-out motion-reduce:transition-none',
                  finding ? FINDING_STROKE[finding] : 'border-[1.5px]',
                  !finding && found && 'border-dashed',
                  done && 'opacity-40',
                  ghost && 'border-dotted opacity-60',
                  outside && 'opacity-25',
                  hush && !outside && 'opacity-40'
                )}
                style={{
                  ...box(annotation.x, annotation.y, annotation.w, annotation.h),
                  borderColor: ink,
                  backgroundColor: tint,
                  ...(finding === 'not_read' ? { backgroundImage: HATCH, color: ink } : {}),
                }}
              />
            )}
            {finding && !outside && (
              <span
                data-testid="review-finding-tag"
                aria-hidden
                className={cn(
                  'absolute z-10 flex size-4 items-center justify-center rounded-full border bg-paper-ink-foreground text-paper-ink',
                  annotation.shape === 'region' ? '-translate-x-1/2 -translate-y-1/2' : 'translate-x-2.5 -translate-y-[200%]',
                  done && 'opacity-60',
                  hush && 'opacity-40'
                )}
                style={{
                  ...(annotation.shape === 'region' && annotation.w
                    ? at(annotation.x + annotation.w, annotation.y)
                    : led
                      ? ledAt(annotation.x, annotation.y, led)
                      : at(annotation.x, annotation.y)),
                  borderColor: ink,
                }}
              >
                <FindingGlyph finding={finding} className="size-2.5" />
              </span>
            )}
            {!stacked.has(annotation.id) && led && (
              <TagLeader x={annotation.x} y={annotation.y} end={led.end} ink={ink} className={cn('z-10', hush && 'opacity-40')} />
            )}
            {!stacked.has(annotation.id) && (
            <span
              className={cn('pointer-events-auto absolute z-10 origin-bottom-left', COMMENT_PIN_ON_POINT, hush && 'opacity-40')}
              style={led ? ledAt(annotation.x, annotation.y, led) : at(annotation.x, annotation.y)}
              data-annotation-id={annotation.id}
              data-keeps-its-size=""
              data-quiet={hush || undefined}
            >
              <CommentPin
                data-testid={ghost ? 'review-ghost-pin' : 'review-pin'}
                className="touch-target"
                number={pinFace(annotation)}
                color={ink}
                onPlan
                tipCorner={led ? tipTowards(led.end) : undefined}
                data-led={led ? true : undefined}
                proposed={proposed}
                found={found}
                done={done}
                ghost={ghost}
                unread={unread.has(annotation.id) && annotation.id !== selectedId}
                forYou={forYou}
                outside={outside}
                active={annotation.id === selectedId}
                aria-label={pinLabel(t, annotation, agentLine, openBy, {
                  ghost,
                  unread: unread.has(annotation.id) && annotation.id !== selectedId,
                  forYou,
                })}
                aria-haspopup="dialog"
                aria-expanded={focused ? !covered && annotation.id === selectedId : undefined}
                title={agentLine}
                onPointerEnter={() => onHover(annotation.id)}
                onPointerLeave={() => onHover(null)}
                data-peer-selected={openBy ? true : undefined}
                onClick={(event) => {
                  event.stopPropagation()
                  onPin(annotation.id, event.detail === 0)
                }}
              />
              {annotation.id === hoveredId && annotation.id !== selectedId && !ghost && !agentLine && <PinTip annotation={annotation} me={readerId} />}
            </span>
            )}
          </div>
        )
      })}
    </>
  )
})

export function PinStack({
  marks,
  spot,
  quiet,
  unread,
  reader,
  onPin,
}: {
  marks: readonly AnnotationView[]
  spot: TagSpot | null
  quiet: boolean
  unread: ReadonlySet<string>
  reader: { me: string | null; canDecide: boolean }
  onPin: (annotationId: string, byKeyboard: boolean) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const inks = new Set(marks.map(markInk))
  const [lead] = marks
  const ink = inks.size === 1 ? markInk(lead) : 'var(--paper-ink)'
  const led = ledSpot(spot)
  const [open, setOpen] = useState(false)
  useBackCloses(open, () => setOpen(false))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {led && <TagLeader x={lead.x} y={lead.y} end={led.end} ink={ink} className={cn('z-10', quiet && 'opacity-40')} />}
      <span
        className={cn('pointer-events-auto absolute z-10 origin-bottom-left', COMMENT_PIN_ON_POINT, quiet && 'opacity-40')}
        style={led ? ledAt(lead.x, lead.y, led) : at(lead.x, lead.y)}
        data-keeps-its-size=""
        data-quiet={quiet || undefined}
      >
        <PopoverTrigger asChild>
          <CommentPin
            data-testid="review-pin-stack"
            data-attr="review-pin-stack"
            className="touch-target"
            stack={marks.length}
            color={ink}
            onPlan
            tipCorner={led ? tipTowards(led.end) : undefined}
                data-led={led ? true : undefined}
            forYou={marks.some((annotation) => waitsOn(annotation, reader))}
            unread={marks.some((annotation) => unread.has(annotation.id))}
            aria-label={t('review.stack', { count: marks.length, numbers: marks.map(markRef).join(', ') })}
          />
        </PopoverTrigger>
      </span>
      <PopoverContent align="start" className="w-64 p-1">
        <ul>
          {marks.map((annotation) => (
            <li key={annotation.id}>
              <button
                type="button"
                className="hover:bg-hover flex min-h-9 w-full items-center gap-2 rounded-[10px] px-2 text-left text-sm pointer-coarse:min-h-11"
                onClick={() => onPin(annotation.id, false)}
                data-attr="review-pin-stack-item"
                data-testid="review-pin-stack-item"
              >
                <CommentPin
                  as="span"
                  number={pinFace(annotation)}
                  color={markInk(annotation)}
                  proposed={annotation.status === 'proposed'}
                  found={foundByAgent(annotation)}
                  done={!isLive(annotation)}
                  forYou={waitsOn(annotation, reader)}
                />
                <span className="min-w-0 flex-1 truncate">{titleOf(annotation)}</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

export function pinTipText(t: ReturnType<typeof useTranslations>, ball: { from: Side; to: Side | null }, me: string | null): string {
  const mine = (side: Side) => side.userId !== null && side.userId === me
  const name = (side: Side) => side.name || t('review.someone')
  const raised = mine(ball.from) ? t('review.pinTip.raisedByYou') : t('review.pinTip.raisedBy', { name: name(ball.from) })
  if (!ball.to || ball.to.userId === ball.from.userId) return raised
  return `${raised} · ${mine(ball.to) ? t('review.pinTip.withYou') : t('review.pinTip.with', { name: name(ball.to) })}`
}

/** Hovering a pin: who raised it, then who holds it, inside the panel that holds the plan. */
function PinTip({ annotation, me }: { annotation: AnnotationView; me: string | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const tip = useRef<HTMLSpanElement | null>(null)
  const [place, setPlace] = useState<TipPlace>({ dx: 0, above: false })
  useLayoutEffect(() => {
    const node = tip.current
    if (!node) return
    const rect = node.getBoundingClientRect()
    const fits = tipInside(rect, clipOf(node))
    const scale = node.offsetWidth > 0 ? rect.width / node.offsetWidth : 1
    setPlace({ dx: fits.dx / (scale || 1), above: fits.above })
  }, [])
  const ball = ballOfCard(annotation, me)
  if (!ball) return null
  return (
    <span
      ref={tip}
      role="tooltip"
      className={cn(
        'bg-foreground text-background pointer-events-none absolute left-full z-30 ml-1 rounded-sm px-2 py-1 text-xs font-medium whitespace-nowrap shadow-floating',
        place.above ? 'bottom-full mb-1' : 'top-full mt-1'
      )}
      style={place.dx ? { transform: `translateX(${place.dx}px)` } : undefined}
      data-testid="review-pin-tip"
    >
      {pinTipText(t, ball, me)}
    </span>
  )
}
