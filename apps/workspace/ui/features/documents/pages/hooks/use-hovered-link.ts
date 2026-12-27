'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { linkSpanAt, type LinkSpan } from '../lib/link-span'

const REST_MS = 250

export interface HoveredLink {
  readonly span: LinkSpan
  readonly isTapped: boolean
  readonly anchor: { readonly getBoundingClientRect: () => DOMRect }
}

/** A link of more than one line has a box for each; the one under the mouse is meant. */
function anchorOf(link: Element, y: number): HoveredLink['anchor'] {
  const line = [...link.getClientRects()].findIndex(({ top, bottom }) => top <= y && y <= bottom)
  let last = link.getBoundingClientRect()
  return {
    getBoundingClientRect: () => {
      if (link.isConnected) last = link.getClientRects()[line] ?? link.getBoundingClientRect()
      return last
    },
  }
}

/** The link the mouse rests on, or the one a finger taps while the page is being written on. */
export function useHoveredLink(editor: Editor, isHeld: boolean): { readonly hovered: HoveredLink | null; readonly stay: () => void; readonly leave: () => void; readonly close: () => void } {
  const [hovered, setHovered] = useState<HoveredLink | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const over = useRef<Element | null>(null)
  const stay = useCallback(() => window.clearTimeout(timer.current), [])
  const later = useCallback((next: () => void) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(next, REST_MS)
  }, [])
  const close = useCallback(() => {
    stay()
    over.current = null
    setHovered(null)
  }, [stay])
  const leave = useCallback(() => later(close), [close, later])

  useEffect(() => {
    if (isHeld) return
    const field = editor.view.dom
    const isInText = (link: Element | null): link is Element => link !== null && !link.closest('[data-node-view-wrapper]')
    const show = (link: Element, clientY: number, isTapped: boolean): boolean => {
      const span = editor.isDestroyed || !link.isConnected || !editor.state.selection.empty ? null : linkSpanAt(editor.view, editor.view.posAtDOM(link, 0))
      setHovered(span && { span, isTapped, anchor: anchorOf(link, clientY) })
      return span !== null
    }
    let isFinger = false
    const press = ({ pointerType }: PointerEvent): void => {
      isFinger = pointerType === 'touch' && editor.isEditable && editor.view.hasFocus()
      close()
    }
    const tap = (event: MouseEvent): void => {
      const link = isFinger && event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!isInText(link)) return
      stay()
      if (!show(link, event.clientY, true)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const move = ({ target, pointerType, buttons, clientY }: PointerEvent): void => {
      const found = pointerType === 'mouse' && buttons === 0 && target instanceof Element ? target.closest('a[href]') : null
      const link = isInText(found) ? found : null
      if (link && link === over.current) return stay()
      over.current = link
      if (!link) return leave()
      later(() => void show(link, clientY, false))
    }
    field.addEventListener('pointerover', move)
    field.addEventListener('pointerleave', move)
    field.addEventListener('pointerdown', press)
    field.addEventListener('click', tap, true)
    field.addEventListener('keydown', close)
    editor.on('update', close)
    return () => {
      stay()
      field.removeEventListener('pointerover', move)
      field.removeEventListener('pointerleave', move)
      field.removeEventListener('pointerdown', press)
      field.removeEventListener('click', tap, true)
      field.removeEventListener('keydown', close)
      editor.off('update', close)
    }
  }, [close, editor, isHeld, later, leave, stay])

  return { hovered, stay, leave, close }
}
