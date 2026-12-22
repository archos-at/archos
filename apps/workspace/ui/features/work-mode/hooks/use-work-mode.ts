'use client'

import { useCallback, useEffect } from 'react'
import { create } from 'zustand'
import { readWorkMode, saveWorkMode } from '@/adapters/api/work-mode-client'
import type { WorkMode, WorkModeView } from '@/lib/autonomy/wire'

const useHeld = create<{ view: WorkModeView | null; about: string | null }>(() => ({ view: null, about: null }))

let latest = 0

/** Only the newest question is answered: a slow read never undoes a choice made after it. */
async function hold(about: string | null, question: Promise<WorkModeView>): Promise<void> {
  const mine = ++latest
  const view = await question
  if (mine === latest) useHeld.setState({ view, about })
}

export const inForce = ({ mode, allowed, backToAsking }: WorkModeView): WorkMode =>
  mode === 'report' && allowed && !backToAsking ? 'report' : 'ask'

export interface WorkModeSwitching {
  view: WorkModeView | null
  choose: (mode: WorkMode) => Promise<void>
  reload: () => void
}

/** The person's own switch, read again whenever a turn or another window may have moved it. */
export function useWorkMode(conversationId: string | null, turnRunning: boolean): WorkModeSwitching {
  const { view, about } = useHeld()
  const reload = useCallback(() => {
    void hold(conversationId, readWorkMode(conversationId)).catch(() => undefined)
  }, [conversationId])
  useEffect(() => {
    if (!turnRunning) reload()
  }, [turnRunning, reload])
  useEffect(() => {
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])
  const choose = useCallback(
    async (mode: WorkMode): Promise<void> => {
      const before = useHeld.getState()
      if (before.view) useHeld.setState({ view: { ...before.view, mode, backToAsking: false }, about: conversationId })
      try {
        await hold(conversationId, saveWorkMode(mode))
      } catch (error) {
        useHeld.setState(before)
        reload()
        throw error
      }
    },
    [conversationId, reload]
  )
  return { view: view && { ...view, backToAsking: view.backToAsking && about === conversationId }, choose, reload }
}
