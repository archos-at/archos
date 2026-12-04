'use client'

import { memo, type JSX } from 'react'
import { identityInk } from '@/components/ui/avatar-identity'
import { COMMENT_PIN_ON_POINT, CommentPin } from '@/components/ui/comment-pin'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isAgentKind } from '@/lib/agent-kind'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import { foundByAgent, waitsOn } from '../../../lib/review-balls'
import { cn } from '@/lib/utils'
import type { RoomPeerState } from '../../../hooks/use-document-room'
import { at, box } from '../../../lib/review-overlay-geometry'
import { pinLabel } from '../../../lib/review-pin-label'
import { useAgentByline } from '../agent-attribution'
import { FINDING_STROKE, FindingGlyph, HATCH } from '../finding-look'
import { ballOfCard } from '../thread-card/ball-line'

export function markInk(annotation: Pick<AnnotationView, 'authorKind' | 'createdBy'> & { acceptedBy?: string | null }): string {
  if (!isAgentKind(annotation.authorKind)) return identityInk(annotation.createdBy)
  return annotation.acceptedBy ? identityInk(annotation.acceptedBy) : 'var(--paper-ink)'
}

export const PageMarks = memo(function PageMarks({
  marks,
  ghost = false,
  inFocus = null,
  unread,
  focused,
  selectedId,
  hoveredId,
  selections,
  readerId = null,
  canDecide = false,
  onPin,
  onHover,
}: {
  marks: readonly AnnotationView[]
  ghost?: boolean
  /** The items of the group the list has open, while that group is someone else's; every other pin is a dot. */
  inFocus?: ReadonlySet<string> | null
  unread: ReadonlySet<string>
  focused: boolean
  selectedId: string | null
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
  return (
    <>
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
        return (
          <div key={annotation.id} className={cn('contents', active && '[&>*]:z-20')}>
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
                  outside && 'opacity-25'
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
                  'absolute z-10 flex size-4 items-center justify-center rounded-full border bg-sheet text-foreground',
                  annotation.shape === 'region' ? '-translate-x-1/2 -translate-y-1/2' : 'translate-x-2.5 -translate-y-[200%]',
                  done && 'opacity-60'
                )}
                style={{
                  ...(annotation.shape === 'region' && annotation.w
                    ? at(annotation.x + annotation.w, annotation.y)
                    : at(annotation.x, annotation.y)),
                  borderColor: ink,
                }}
              >
                <FindingGlyph finding={finding} className="size-2.5" />
              </span>
            )}
            <span
              className={cn('pointer-events-auto absolute z-10', COMMENT_PIN_ON_POINT)}
              style={at(annotation.x, annotation.y)}
            >
              <CommentPin
                data-testid={ghost ? 'review-ghost-pin' : 'review-pin'}
                className="touch-target"
                number={annotation.number}
                color={ink}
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
                aria-expanded={focused ? annotation.id === selectedId : undefined}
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
          </div>
        )
      })}
    </>
  )
})

/** Hovering a pin: who raised it, then who holds it. */
function PinTip({ annotation, me }: { annotation: AnnotationView; me: string | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const ball = ballOfCard(annotation, me)
  if (!ball) return null
  const name = (side: { userId: string | null; name: string }) =>
    side.userId !== null && side.userId === me ? t('review.ball.you') : side.name || t('review.someone')
  const raised = t('review.pinTip.raisedBy', { name: name(ball.from) })
  const text = ball.to && ball.to.userId !== ball.from.userId ? `${raised} · ${t('review.pinTip.with', { name: name(ball.to) })}` : raised
  return (
    <span
      role="tooltip"
      className="bg-foreground text-background pointer-events-none absolute top-full left-full z-30 mt-1 ml-1 rounded-sm px-2 py-1 text-xs font-medium whitespace-nowrap shadow-floating"
      data-testid="review-pin-tip"
    >
      {text}
    </span>
  )
}
