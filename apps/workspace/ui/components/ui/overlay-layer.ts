'use client'

import * as React from 'react'
import type * as DialogPrimitive from '@radix-ui/react-dialog'

interface Sight {
  opacity: string
  transform: string
}

type OutsideHandler = NonNullable<React.ComponentProps<typeof DialogPrimitive.Content>['onInteractOutside']>

const TYPING = 'input, textarea, [contenteditable="true"]'

const keyframeMovements = (panel: HTMLElement): CSSAnimation[] =>
  panel.getAnimations().filter((animation): animation is CSSAnimation => 'animationName' in animation && animation.playState === 'running')

/** Lets the movement a panel has just begun start where the panel was last seen. A keyframe alone starts at the far end. */
export function startWhereSeen(movement: Animation, seen: Sight): void {
  const effect = movement.effect
  if (!(effect instanceof KeyframeEffect)) return
  const keyframes = effect.getKeyframes()
  const end = keyframes.findLast((keyframe) => keyframe.offset === 1 || keyframe.computedOffset === 1)
  effect.setKeyframes([{ ...seen, offset: 0 }, { opacity: end?.opacity, transform: end?.transform, offset: 1 }].map(withoutGaps))
}

const withoutGaps = (keyframe: Keyframe): Keyframe => Object.fromEntries(Object.entries(keyframe).filter(([, value]) => value !== undefined))

function takeFocusBack(panel: HTMLElement): void {
  const focused = document.activeElement
  if (panel.getAttribute('role') === 'tooltip' || panel.contains(focused) || focused?.matches(TYPING)) return
  panel.focus({ preventScroll: true })
}

function followMovements(panel: HTMLElement): () => void {
  let frame = 0
  let state = panel.dataset.state
  let seen: Sight | null = null
  const look = (): void => {
    const movements = keyframeMovements(panel)
    if (panel.dataset.state !== state) {
      state = panel.dataset.state
      if (seen) for (const movement of movements) startWhereSeen(movement, seen)
      if (seen && state === 'open') takeFocusBack(panel)
    }
    const { opacity, transform } = getComputedStyle(panel)
    seen = movements.length > 0 ? { opacity, transform } : null
    frame = seen ? requestAnimationFrame(look) : 0
  }
  const begin = (event: AnimationEvent): void => {
    if (event.target !== panel || frame) return
    state = panel.dataset.state
    look()
  }
  panel.addEventListener('animationstart', begin)
  return () => {
    cancelAnimationFrame(frame)
    panel.removeEventListener('animationstart', begin)
  }
}

/** A panel that turns round where it stands when it is opened and closed quickly, and that no longer answers a press while it leaves. */
export function useOverlayLayer<Panel extends HTMLElement>(
  forwarded: React.ForwardedRef<Panel>,
  onInteractOutside?: OutsideHandler
): { ref: React.RefCallback<Panel>; onInteractOutside: OutsideHandler } {
  const pressedWhileLeaving = React.useRef(false)
  const ref = React.useCallback(
    (panel: Panel | null) => {
      if (!panel) return
      const release: unknown = typeof forwarded === 'function' ? forwarded(panel) : undefined
      if (forwarded && typeof forwarded === 'object') forwarded.current = panel
      const press = (): void => {
        pressedWhileLeaving.current = panel.dataset.state === 'closed'
      }
      const stopFollowing = followMovements(panel)
      document.addEventListener('pointerdown', press, true)
      return () => {
        stopFollowing()
        document.removeEventListener('pointerdown', press, true)
        if (typeof release === 'function') release()
        else if (typeof forwarded === 'function') forwarded(null)
        else if (forwarded) forwarded.current = null
      }
    },
    [forwarded]
  )
  const guarded = React.useCallback<OutsideHandler>(
    (event) => {
      if (pressedWhileLeaving.current) event.preventDefault()
      onInteractOutside?.(event)
    },
    [onInteractOutside]
  )
  return { ref, onInteractOutside: guarded }
}
