'use client'

import { useSyncExternalStore } from 'react'

const LOOK_EVERY_MS = 250
const LOOK_FOR_MS = 10_000

export const insideTheProgram = (): boolean => typeof window !== 'undefined' && 'CadHost' in window

/** The add-on may hand over its bridge after the page has loaded, and says nothing when it does. */
function untilHandedOver(changed: () => void): () => void {
  const started = Date.now()
  const timer = setInterval(() => {
    if (!insideTheProgram() && Date.now() - started < LOOK_FOR_MS) return
    clearInterval(timer)
    changed()
  }, LOOK_EVERY_MS)
  return () => clearInterval(timer)
}

/** Whether the CAD program shows this page: beside a drawing the menus lead to chats and the connection, and to nothing else. */
export const useInsideProgram = (): boolean => useSyncExternalStore(untilHandedOver, insideTheProgram, () => false)
