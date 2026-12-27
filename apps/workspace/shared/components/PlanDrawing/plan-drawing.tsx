'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState, type JSX } from 'react'
import type { PlanCanvasProps } from '@/features/diagrams/sketch/plan-canvas'
import { useLocale, useTranslations } from '@/i18n'
import { diagramsCopy } from '@/i18n/namespaces/diagrams'
import { cn } from '@/lib/utils'
import { DRAWING_UNITS, type DrawingView } from '@/lib/plan-drawings/wire'

function Waiting({ error }: { error?: Error | null }): JSX.Element {
  const t = useTranslations(diagramsCopy)
  return (
    <div className="flex h-full items-center justify-center text-sm" role="status">
      <span className="bg-popover rounded-control px-3 py-1.5 shadow-md">{t(error ? 'sketch.loadFailed' : 'sketch.loading')}</span>
    </div>
  )
}

const PlanCanvas = dynamic(() => import('@/features/diagrams/sketch/plan-canvas'), {
  ssr: false,
  loading: ({ error }) => <Waiting error={error} />,
})

/** Excalidraw laid over a page of the plan viewer; the editor loads when this is shown. */
export function PlanDrawingCanvas(props: Omit<PlanCanvasProps, 'langCode'>): JSX.Element {
  const { locale } = useLocale()
  return <PlanCanvas {...props} langCode={locale === 'de' ? 'de-DE' : 'en'} />
}

interface Shown {
  url: string
  box: { x: number; y: number; width: number; height: number }
}

const share = (units: number): string => `${(units / DRAWING_UNITS) * 100}%`

/** One drawing as a picture in its place on the page, scaling with it at no cost to scrolling. */
export function PlanDrawingPicture({ drawing, aspect, alt, isFaded, tag }: { drawing: DrawingView; aspect: number; alt: string; isFaded: boolean; tag?: string }): JSX.Element | null {
  const [shown, setShown] = useState<Shown | null>(null)
  const { form, elements } = drawing
  useEffect(() => {
    let isLeft = false
    void import('@/features/diagrams/sketch/plan-render')
      .then(({ drawingPicture }) => drawingPicture({ form, elements }, aspect))
      .then(({ svg, box }) => {
        if (!isLeft) setShown({ url: URL.createObjectURL(svg), box })
      })
      .catch(() => undefined)
    return () => {
      isLeft = true
    }
  }, [form, elements, aspect])
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown.url)), [shown])
  if (!shown) return null
  const { url, box } = shown
  const place = { left: share(box.x), top: share(box.y / aspect), width: share(box.width), height: share(box.height / aspect) }
  return (
    <>
      {/* oxlint-disable-next-line nextjs/no-img-element -- a blob URL of this very page */}
      <img
        src={url}
        alt={alt}
        draggable={false}
        data-testid="plan-drawing"
        data-drawing-id={drawing.id}
        className="absolute max-w-none"
        style={{ ...place, ...(isFaded && { opacity: 0.35, filter: 'drop-shadow(0 0 1px white) drop-shadow(0 0 1px white)' }) }}
      />
      {tag && (
        <span
          aria-hidden
          data-testid="plan-drawing-tag"
          className={cn('absolute z-[1]', isFaded && 'outline-foreground/60 ring-background/70 rounded-sm outline-1 outline-dashed ring-1')}
          style={place}
        >
          <span
            className={cn(
              'absolute left-0 rounded-sm px-1 text-[10px] leading-4 font-medium whitespace-nowrap',
              isFaded ? 'bg-background text-foreground outline-foreground/60 top-full outline-1 outline-dashed' : 'bg-foreground text-background bottom-full'
            )}
          >
            {tag}
          </span>
        </span>
      )}
    </>
  )
}
