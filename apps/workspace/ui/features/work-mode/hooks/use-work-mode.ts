'use client'

import { useEffect } from 'react'
import { create } from 'zustand'
import { readWorkMode, saveWorkMode } from '@/adapters/api/work-mode-client'
import type { WorkMode, WorkModeView } from '@/lib/autonomy/wire'

const useHeld = create<{ view: WorkModeView | null }>(() => ({ view: null }))

let latest = 0

/** Only the newest question is answered: a slow read never undoes a choice made after it. */
async function hold(question: Promise<WorkModeView>): Promise<void> {
  const mine = ++latest
  const view = await question
  if (mine === latest) useHeld.setState({ view })
}

export const lookAgain = (): void => void hold(readWorkMode()).catch(() => undefined)

async function choose(mode: WorkMode): Promise<void> {
  const before = useHeld.getState()
  if (before.view) useHeld.setState({ view: { ...before.view, mode } })
  try {
    await hold(saveWorkMode(mode))
  } catch (error) {
    useHeld.setState(before)
    lookAgain()
    throw error
  }
}

/** The person's own switch, read again whenever a turn or another window may have moved it. */
export function useWorkMode(turnRunning: boolean): { view: WorkModeView | null; choose: (mode: WorkMode) => Promise<void> } {
  const view = useHeld((held) => held.view)
  useEffect(() => {
    if (!turnRunning) lookAgain()
  }, [turnRunning])
  useEffect(() => {
    window.addEventListener('focus', lookAgain)
    return () => window.removeEventListener('focus', lookAgain)
  }, [])
  return { view, choose }
}

export const useWorksWithoutAsking = (): boolean => useHeld((held) => held.view?.mode === 'report')
