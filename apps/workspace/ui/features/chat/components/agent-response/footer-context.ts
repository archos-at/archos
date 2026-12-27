'use client'

import { createContext, useContext } from 'react'
import type { AnswerFooterEvent, FooterPanel } from '../../lib/answer-footer-machine'

export interface AnswerFooterControls {
  panel: FooterPanel | null
  send: (event: AnswerFooterEvent) => void
  drawerId: string
  standingSources: number
  setStandingSources: (standing: number) => void
  /** What the phone's menu says about the details; absent when the answer has none. */
  details?: { needsAttention: boolean }
}

export const AnswerFooterContext = createContext<AnswerFooterControls | null>(null)

/** The footer's drawer, for a trigger on its line; null outside an answer footer. */
export const useAnswerFooter = (): AnswerFooterControls | null => useContext(AnswerFooterContext)
