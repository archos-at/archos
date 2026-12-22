'use client'

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { MARK_INK, NEWER_INK, OLDER_INK, rgbCss } from '@/features/documents/components/revision-compare/lib/tint'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { olderTransform, type ComparedPage, type Zoom } from './compare-result'

export type CompareMode = 'swipe' | 'overlay'

const MARK = rgbCss(MARK_INK)
const share = (value: number): string => `${value * 100}%`

interface PlanStageProps {
  sheets: { older: string; newer: string } | null
  compared: ComparedPage
  mode: CompareMode
  picked: CompareRegion | null
  zoom: Zoom
  onPick: (region: CompareRegion | null) => void
}

export function PlanStage({ sheets, compared, mode, picked, zoom, onPick }: PlanStageProps) {
  const t = useTranslations(mcpAppsCopy)
  const [divider, setDivider] = useState(50)
  const sheet = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const drawn = sheets !== null

  useLayoutEffect(() => {
    const element = sheet.current
    if (!element) return
    const observer = new ResizeObserver(() => setSize({ width: element.offsetWidth, height: element.offsetHeight }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [drawn])

  if (!sheets) return <Skeleton className="aspect-[1.414] w-full" data-testid="plan-stage-loading" />

  const overlay = mode === 'overlay'
  const dividerInSheet = (zoom.x + divider / 100) / zoom.scale
  const olderClip: CSSProperties = overlay ? {} : { clipPath: `inset(0 ${share(1 - dividerInSheet)} 0 0)` }

  return (
    <div className="flex flex-col gap-2">
      <div className="border-border rounded-card relative overflow-hidden border bg-white" data-testid="plan-stage" data-mode={mode}>
        <div
          ref={sheet}
          className="relative isolate origin-top-left transition-transform duration-quick ease-out motion-reduce:transition-none"
          style={{ transform: `translate(${share(-zoom.x)}, ${share(-zoom.y)}) scale(${zoom.scale})` }}
        >
          <Sheet src={sheets.newer} alt={t('planCompare.newerSheet', { name: compared.newerName })} ink={overlay ? rgbCss(NEWER_INK) : null} />
          <div className="absolute inset-0 overflow-hidden" style={{ ...olderClip, mixBlendMode: overlay ? 'multiply' : 'normal', background: overlay ? 'none' : 'white' }}>
            <div className="absolute inset-0 origin-top-left" style={{ transform: olderTransform(compared.alignment, size.width, size.height) }}>
              <Sheet src={sheets.older} alt={t('planCompare.olderSheet', { name: compared.olderName })} ink={overlay ? rgbCss(OLDER_INK) : null} filled />
            </div>
          </div>
          {compared.changes.map((change, index) => (
            <button
              key={index}
              type="button"
              data-testid="plan-stage-change"
              tabIndex={-1}
              aria-hidden
              title={change.label}
              onClick={() => onPick(picked === change ? null : change)}
              className="absolute cursor-pointer rounded-[2px]"
              style={{
                left: share(change.x),
                top: share(change.y),
                width: share(change.w),
                height: share(change.h),
                outline: `${(picked === change ? 2.5 : 1.5) / zoom.scale}px solid ${MARK}`,
                outlineOffset: `${2 / zoom.scale}px`,
              }}
            />
          ))}
        </div>
        {!overlay && (
          <>
            <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2" style={{ left: `${divider}%`, background: MARK }} />
            <Name side="left">{compared.olderName}</Name>
            <Name side="right">{compared.newerName}</Name>
          </>
        )}
      </div>
      {overlay ? (
        <p className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <Ink ink={rgbCss(OLDER_INK)}>{t('planCompare.onlyOlder', { name: compared.olderName })}</Ink>
          <Ink ink={rgbCss(NEWER_INK)}>{t('planCompare.onlyNewer', { name: compared.newerName })}</Ink>
        </p>
      ) : (
        <input
          type="range"
          min={0}
          max={100}
          value={divider}
          onChange={(event) => setDivider(Number(event.target.value))}
          aria-label={t('planCompare.divider')}
          aria-valuetext={t('planCompare.dividerAt', { share: divider })}
          className="accent-primary h-6 w-full cursor-ew-resize pointer-coarse:h-11"
        />
      )}
    </div>
  )
}

function Sheet({ src, alt, ink, filled = false }: { src: string; alt: string; ink: string | null; filled?: boolean }) {
  return (
    <div className={filled ? 'relative isolate size-full' : 'relative isolate'}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL in a host's frame; there is no image optimizer there */}
      <img src={src} alt={alt} draggable={false} className={filled ? 'block size-full' : 'block h-auto w-full'} />
      {ink && <div aria-hidden className="absolute inset-0" style={{ background: ink, mixBlendMode: 'lighten' }} />}
    </div>
  )
}

function Name({ side, children }: { side: 'left' | 'right'; children: string }) {
  return (
    <span
      className={`absolute bottom-2 max-w-[45%] truncate rounded-[4px] bg-white/90 px-1.5 py-0.5 text-xs text-neutral-900 ${side === 'left' ? 'left-2' : 'right-2'}`}
    >
      {children}
    </span>
  )
}

function Ink({ ink, children }: { ink: string; children: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: ink }} />
      <span className="truncate">{children}</span>
    </span>
  )
}
