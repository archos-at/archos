'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'

import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'

import { onCameraFrameOf } from '../lib/camera-frame'
import { type CubeFace, placeCubeFaces } from '../lib/view-cube'
import type { BimCameraView } from '../lib/viewer-camera'

const SIZE = 56
const BOX = Math.ceil(SIZE * Math.sqrt(3))
const INSET = (BOX - SIZE) / 2
const FACES: readonly CubeFace[] = ['top', 'north', 'south', 'east', 'west', 'bottom']

export function ViewCube({
  canvasRef,
  onView,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  onView: (view: BimCameraView) => void
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const faceRefs = useRef(new Map<CubeFace, HTMLElement>())

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    return onCameraFrameOf(canvas, (frame) => {
      const placed = placeCubeFaces(frame, SIZE)
      const root = rootRef.current
      if (!root) return
      root.style.visibility = placed ? 'visible' : 'hidden'
      for (const face of placed ?? []) {
        const node = faceRefs.current.get(face.face)
        if (!node) continue
        node.style.transform = face.transform
        node.style.visibility = face.visible ? 'visible' : 'hidden'
      }
    })
  }, [canvasRef])

  return (
    <div
      ref={rootRef}
      data-testid="model-view-cube"
      aria-hidden="true"
      className="pointer-events-none absolute top-3 right-3 z-10"
      style={{ width: BOX, height: BOX, visibility: 'hidden' }}
    >
      {FACES.map((face) => (
        <button
          key={face}
          type="button"
          tabIndex={-1}
          data-face={face}
          data-attr="model-cube-turn"
          ref={(node) => {
            if (node) faceRefs.current.set(face, node)
            else faceRefs.current.delete(face)
          }}
          disabled={face === 'bottom'}
          onClick={face === 'bottom' ? undefined : () => onView(face)}
          className={cn(
            'border-foreground/15 text-foreground/70 absolute flex items-center justify-center border text-[10px] font-medium tracking-wide uppercase transition-colors select-none',
            face === 'top' ? 'bg-background' : 'bg-[color-mix(in_oklab,var(--background),var(--foreground)_7%)]',
            face !== 'bottom' && 'hover:bg-[color-mix(in_oklab,var(--background),var(--foreground)_16%)] hover:text-foreground pointer-events-auto cursor-pointer'
          )}
          style={{ left: INSET, top: INSET, width: SIZE, height: SIZE, visibility: 'hidden' }}
        >
          {face === 'bottom' ? null : t(`viewer.cube.${face}`)}
        </button>
      ))}
    </div>
  )
}
