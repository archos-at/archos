'use client'

import type { JSX } from 'react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { fitName, type FittedName } from '@/lib/text/fit-name'
import { cn } from '@/lib/utils'

export function FittedName({
  text,
  lines = 1,
  firstLineInset = 0,
  className,
}: {
  text: string
  lines?: number
  firstLineInset?: number
  className?: string
}): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null)
  const [fitted, setFitted] = useState<FittedName | null>(null)
  const fit = useCallback(() => {
    const element = ref.current
    const measure = element ? measurerFor(element) : null
    if (!element || !measure) return
    const width = element.getBoundingClientRect().width
    if (width <= 0) return
    const next = fitName(text, { width: width - 0.5, lines, measure, firstLineInset })
    setFitted((current) => (current && sameLines(current, next) ? current : next))
  }, [text, lines, firstLineInset])
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    fit()
    const stop = observeWidth(element, fit)
    document.fonts?.addEventListener('loadingdone', fit)
    return () => {
      stop()
      document.fonts?.removeEventListener('loadingdone', fit)
    }
  }, [fit])

  return (
    <span
      ref={ref}
      className={cn('block min-w-0 max-w-full', className)}
      title={fitted?.cut ? text : undefined}
      data-fitted={fitted ? (fitted.cut ? 'cut' : 'whole') : undefined}
    >
      {fitted ? (
        <>
          <span className="sr-only">{text}</span>
          <span data-whole-name={text} className="invisible block h-0 overflow-hidden whitespace-pre before:content-[attr(data-whole-name)]" />
          {fitted.lines.map((line, index) => (
            <span key={index} aria-hidden className="block overflow-hidden whitespace-pre">
              {line}
            </span>
          ))}
        </>
      ) : (
        <span className={cn('block break-normal [overflow-wrap:normal]', lines === 1 ? 'truncate' : 'line-clamp-2')} style={lines > 2 ? { WebkitLineClamp: lines } : undefined}>
          {text}
        </span>
      )}
    </span>
  )
}

const sameLines = (a: FittedName, b: FittedName): boolean => a.cut === b.cut && a.lines.join('\n') === b.lines.join('\n')

let canvas: CanvasRenderingContext2D | null | undefined
let fontSet = ''
const widths = new Map<string, number>()

function measurerFor(element: HTMLElement): ((text: string) => number) | null {
  if (canvas === undefined) {
    try {
      canvas = document.createElement('canvas').getContext('2d')
    } catch {
      canvas = null
    }
    // Widths taken in the fallback font are wrong once the web font is there, under the same font string.
    document.fonts?.addEventListener('loadingdone', () => {
      widths.clear()
      fontSet = ''
    })
  }
  const ctx = canvas
  if (!ctx) return null
  const style = getComputedStyle(element)
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  return (value) => {
    const key = `${font}\u0000${value}`
    const known = widths.get(key)
    if (known !== undefined) return known
    if (fontSet !== font) {
      ctx.font = font
      fontSet = font
    }
    const width = ctx.measureText(value).width
    if (widths.size > 20_000) widths.clear()
    widths.set(key, width)
    return width
  }
}

let observer: ResizeObserver | null = null
const listeners = new Map<Element, () => void>()

function observeWidth(element: Element, onResize: () => void): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {}
  observer ??= new ResizeObserver((entries) => {
    for (const entry of entries) listeners.get(entry.target)?.()
  })
  listeners.set(element, onResize)
  observer.observe(element)
  return () => {
    listeners.delete(element)
    observer?.unobserve(element)
  }
}
