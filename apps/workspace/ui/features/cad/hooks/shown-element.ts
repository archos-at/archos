'use client'

import { useCallback } from 'react'
import { create } from 'zustand'
import { isAbort, problemOf, type CadProblem, type ShowRequest } from '../lib/client'
import { useCadClient } from './client-context'

export interface ElementToShow {
  key: string
  guids?: readonly string[]
  ifcGlobalIds?: readonly string[]
}

export type ShownState = 'showing' | 'shown' | 'missing' | 'failed'

interface ShownStore {
  key: string | null
  state: ShownState
  problem: CadProblem | null
  focus: { projectId: string; projectKey: string } | null
}

/** The CAD program holds one highlight at a time, so the whole page shares one. */
export const useShownStore = create<ShownStore>(() => ({
  key: null,
  state: 'shown',
  problem: null,
  focus: null,
}))

const HIGHLIGHT = '#d92d20'
const MAX_IDS = 2000
const SETTLE_MS = 70

let turn = 0
let running: AbortController | null = null

export function focusedKey(projectId: string): string | undefined {
  const { focus } = useShownStore.getState()
  return focus?.projectId === projectId ? focus.projectKey : undefined
}

export function useShowElement(projectId: string): {
  show: (element: ElementToShow) => void
  clear: () => void
  toggle: (element: ElementToShow) => void
} {
  const client = useCadClient()

  const send = useCallback(
    async (key: string | null, input: Omit<ShowRequest, 'projectKey'>) => {
      const mine = ++turn
      running?.abort()
      const controller = new AbortController()
      running = controller
      useShownStore.setState({ key, state: 'showing', problem: null })
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
      if (mine !== turn) return
      try {
        const answer = await client.show(
          projectId,
          { ...input, projectKey: focusedKey(projectId) },
          controller.signal
        )
        if (mine === turn)
          useShownStore.setState({
            state: key !== null && answer.shown === 0 ? 'missing' : 'shown',
          })
      } catch (error) {
        if (mine === turn && !isAbort(error))
          useShownStore.setState({ state: 'failed', problem: problemOf(error) })
      }
    },
    [client, projectId]
  )

  const show = useCallback(
    ({ key, guids = [], ifcGlobalIds = [] }: ElementToShow) =>
      void send(key, {
        mode: 'highlight',
        zoom: true,
        groups: [
          {
            color: HIGHLIGHT,
            guids: guids.slice(0, MAX_IDS),
            ifcGlobalIds: ifcGlobalIds.slice(0, MAX_IDS),
          },
        ],
      }),
    [send]
  )
  const clear = useCallback(
    () => void send(null, { mode: 'clear', zoom: false, groups: [] }),
    [send]
  )
  const toggle = useCallback(
    (element: ElementToShow) => {
      const now = useShownStore.getState()
      if (now.key === element.key && now.state !== 'failed') clear()
      else show(element)
    },
    [clear, show]
  )
  return { show, clear, toggle }
}
