'use client'

import type { JSX } from 'react'
import { CommentPin, COMMENT_PIN_ON_POINT } from '@/components/ui/comment-pin'
import { markInk } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { cn } from '@/lib/utils'
import { isLive, type AnnotationView } from '@/lib/annotations/types'
import type { ViewerPin } from '../lib/viewpoint-bridge'

/** Hidden until the canvas first places it, so a pin never flashes in the corner. */
export function ModelPins({
  marks,
  pins,
  selectedId,
  onOpen,
  numbered = true,
}: {
  marks: readonly AnnotationView[]
  pins: readonly ViewerPin[]
  selectedId: string | null
  onOpen: (annotationId: string) => void
  /** Off where other numbers stand beside them. */
  numbered?: boolean
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const drawn = new Set(pins.map((pin) => pin.id))
  const atFoot = new Set(pins.filter((pin) => pin.stands === 'foot').map((pin) => pin.id))
  return (
    <>
      {marks
        .filter((mark) => drawn.has(mark.id))
        .map((mark) => (
          <div
            key={mark.id}
            data-pin-id={mark.id}
            className="absolute top-0 left-0 size-0"
            style={{ visibility: 'hidden' }}
          >
            <CommentPin
              number={numbered ? mark.number : undefined}
              color={markInk(mark)}
              proposed={mark.status === 'proposed'}
              done={!isLive(mark)}
              active={mark.id === selectedId}
              tipCorner={atFoot.has(mark.id) ? 'top-left' : undefined}
              className={cn('pointer-events-auto', !atFoot.has(mark.id) && COMMENT_PIN_ON_POINT)}
              aria-label={t('marks.pin', { number: mark.number })}
              data-testid="model-pin"
              onClick={() => onOpen(mark.id)}
            />
          </div>
        ))}
    </>
  )
}
