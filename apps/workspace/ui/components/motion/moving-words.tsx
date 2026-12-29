'use client'

import { Children, useEffect, useState, type ReactNode } from 'react'

type Piece = Exclude<ReactNode, null | undefined | boolean>

const PRESS_ANSWERED_WITHIN_MS = 1500

const isText = (piece: Piece): piece is string | number => typeof piece === 'string' || typeof piece === 'number'

const wordsOf = (pieces: readonly Piece[]) => pieces.map((piece) => (isText(piece) ? String(piece) : '\n')).join('')

const landing = (pieces: readonly Piece[]): ReactNode[] => {
  const shown: ReactNode[] = []
  let run = ''
  const close = () => {
    if (run) shown.push(<span key={`words-${run}`} className="animate-text-lands">{run}</span>)
    run = ''
  }
  for (const piece of pieces) {
    if (isText(piece)) {
      run += piece
      continue
    }
    close()
    shown.push(piece)
  }
  close()
  return shown
}

/** The words standing directly in a control: those its own press brings rise into place, all others are simply there. */
export const useMovingWords = (children: ReactNode): { words: ReactNode; press: () => void } => {
  const pieces = Children.toArray(children) as Piece[]
  const text = wordsOf(pieces)
  const [pressed, setPressed] = useState(false)
  const [shown, setShown] = useState({ text, moves: false })
  if (shown.text !== text) {
    setShown({ text, moves: pressed })
    setPressed(false)
  }
  useEffect(() => {
    if (!pressed) return
    const timer = setTimeout(() => setPressed(false), PRESS_ANSWERED_WITHIN_MS)
    return () => clearTimeout(timer)
  }, [pressed])
  const words = shown.moves ? landing(pieces) : pieces.every(isText) ? text : pieces
  return { words, press: () => setPressed(true) }
}
