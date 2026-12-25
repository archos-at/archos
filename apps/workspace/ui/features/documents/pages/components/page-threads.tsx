'use client'

import { useEffect, useLayoutEffect, useMemo, useState, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { useEditorState } from '@tiptap/react'
import { isCoarsePointer } from '@/components/ui/overlay-focus'
import { MissingMarks, PassageThreads, type PassageSpot } from '../../components/document-view/passage-threads'
import type { PassageMarks } from '../../hooks/use-passage-marks'
import { isLive } from '@/lib/annotations/types'
import { cn } from '@/lib/utils'
import { isFromOthers } from '../lib/edit-origin'
import { placedPassages, markAt, showMarks, type MarkedPassage } from '../lib/page-passages'
import { PAGE_GUTTER } from '../lib/page-surface'
import type { PagePlace } from '../lib/page-words'

const DRAFT = 'draft'
const PIN = 24
const PIN_GAP = 2
const HEADLINE = 28

interface Spots {
  readonly of: ReadonlyMap<string, PagePlace>
  readonly spots: ReadonlyMap<string, PassageSpot>
  readonly width: number
}

/** The page keeps the words a comment was written on as its selection; the browser knows whether some are marked now. */
const marksWordsIn = (text: HTMLElement): boolean => {
  const selection = document.getSelection()
  return selection !== null && !selection.isCollapsed && text.contains(selection.anchorNode)
}

const NO_SPOTS: Spots = { of: new Map(), spots: new Map(), width: 0 }

interface Line {
  readonly left: number
  readonly top: number
  readonly bottom: number
}

export function lineAt({ view }: Pick<Editor, 'view'>, position: number, side: 1 | -1): Line {
  const { node } = view.domAtPos(position, side)
  let element = node instanceof HTMLElement ? node : node.parentElement
  if (element && element.getClientRects().length > 0) return view.coordsAtPos(position, side)
  while (element && element.getClientRects().length === 0) element = element.parentElement
  const { left, top, height } = (element ?? view.dom).getBoundingClientRect()
  return { left, top, bottom: top + Math.min(height, HEADLINE) }
}

export function besideText(lines: readonly { readonly id: string; readonly top: number; readonly bottom: number }[]): Map<string, number> {
  const feet = new Map<string, number>()
  let last = -Infinity
  for (const { id, top, bottom } of lines.toSorted((one, other) => one.top - other.top)) {
    const foot = Math.max((top + bottom + PIN) / 2, last + PIN + PIN_GAP)
    feet.set(id, foot)
    last = foot
  }
  return feet
}

function spotsOf(editor: Editor, places: ReadonlyMap<string, PagePlace>): Spots {
  const frame = editor.view.dom.parentElement?.parentElement ?? editor.view.dom
  const { left, top, width } = frame.getBoundingClientRect()
  const gutter = Number.parseFloat(getComputedStyle(editor.view.dom).paddingRight) || 0
  const x = width - Math.max(gutter / 2 + PIN / 2, PIN)
  const lines = [...places].map(([id, place]) => {
    const start = lineAt(editor, place.from, 1)
    return { id, left: start.left - left, top: start.top - top, bottom: start.bottom - top, foot: lineAt(editor, place.to, -1).bottom - top }
  })
  const feet = besideText(lines.filter(({ id }) => id !== DRAFT))
  return { of: places, width, spots: new Map(lines.map(({ id, left: begins, foot }) => [id, { left: begins, pin: { x, y: feet.get(id) ?? 0 }, foot }])) }
}

export function PageThreads({ editor, marks, linkBase }: { editor: Editor; marks: PassageMarks; linkBase: string | null }): JSX.Element {
  const { review } = marks
  const { select, selectedId } = review
  const draft = review.draft?.passage ?? null
  const passages = useMemo((): readonly MarkedPassage[] => {
    const stored = marks.marks.map((mark) => ({ id: mark.id, passage: mark.passage, isLive: isLive(mark) }))
    return draft ? [...stored, { id: DRAFT, passage: draft, isLive: true }] : stored
  }, [draft, marks.marks])
  const openId = draft ? DRAFT : selectedId
  useEffect(() => {
    if (!editor.isDestroyed) editor.view.dispatch(showMarks(editor.state, { marks: passages, openId }))
  }, [editor, openId, passages])

  const { places, marks: found } = useEditorState({ editor, selector: ({ editor: current }) => placedPassages(current.state), equalityFn: Object.is })
  const [{ of: placed, spots, width }, setSpots] = useState(NO_SPOTS)
  useLayoutEffect(() => {
    if (places.size === 0) return setSpots((shown) => (shown.spots.size === 0 ? shown : NO_SPOTS))
    const place = (): void => {
      if (!editor.isDestroyed) setSpots(spotsOf(editor, places))
    }
    place()
    const resized = new ResizeObserver(place)
    resized.observe(editor.view.dom)
    return () => resized.disconnect()
  }, [editor, places])

  useEffect(() => {
    const text = editor.view.dom
    const threadUnder = ({ target, clientX, clientY }: MouseEvent): string | null | undefined => {
      if (draft || marksWordsIn(text) || !(target instanceof Element) || target.closest('a, button, input')) return undefined
      const at = editor.view.posAtCoords({ left: clientX, top: clientY })
      return at ? markAt(editor.state, at.pos) : null
    }
    const leaveKeyboardDown = (event: MouseEvent): void => {
      if (!isCoarsePointer() || editor.view.hasFocus()) return
      const id = threadUnder(event)
      if (id && id !== selectedId) event.preventDefault()
    }
    const open = (event: MouseEvent): void => {
      const id = threadUnder(event)
      if (id !== undefined) select(id)
    }
    const close = ({ transaction }: { transaction: Transaction }): void => {
      if (!draft && !isFromOthers(transaction)) select(null)
    }
    const leave = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || draft || selectedId === null) return
      event.preventDefault()
      event.stopPropagation()
      select(null)
    }
    text.addEventListener('mousedown', leaveKeyboardDown, true)
    text.addEventListener('click', open)
    text.addEventListener('keydown', leave, true)
    editor.on('update', close)
    return () => {
      text.removeEventListener('mousedown', leaveKeyboardDown, true)
      text.removeEventListener('click', open)
      text.removeEventListener('keydown', leave, true)
      editor.off('update', close)
    }
  }, [draft, editor, select, selectedId])

  return (
    <>
      {found === passages && <MissingMarks marks={marks} spots={places} className={cn(PAGE_GUTTER, 'pb-4')} />}
      <PassageThreads marks={marks} spots={spots} draftSpot={spots.get(DRAFT) ?? null} isPlaced={found === passages && (places.size === 0 || placed === places)} width={width} linkBase={linkBase} />
    </>
  )
}
