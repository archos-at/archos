'use client'

import { useCallback, useEffect, useRef } from 'react'
import { create } from 'zustand'
import { isAbort, problemOf, type CadProblem, type ShowRequest } from '../lib/client'
import { useCadClient } from './client-context'

export interface ElementToShow {
  key: string
  guids?: readonly string[]
  ifcGlobalIds?: readonly string[]
}

export type ShownState = 'showing' | 'shown' | 'missing' | 'unseen' | 'failed'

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
const COLORS_REMOVED_VIEW_KEPT: Omit<ShowRequest, 'projectKey'> = { mode: 'highlight', zoom: false, groups: [] }
const MAX_IDS = 2000
const SETTLE_MS = 70

let turn = 0
let running: AbortController | null = null

export function focusedKey(projectId: string): string | undefined {
  const { focus } = useShownStore.getState()
  return focus?.projectId === projectId ? focus.projectKey : undefined
}

interface HowToShow {
  zoom: boolean
  window?: ShowRequest['window']
}

/** `projectKey` names the model where nothing on the page has said which one is meant. What is shown stays until it is ended. */
export function useShowElement(
  projectId: string,
  projectKey?: string
): {
  show: (element: ElementToShow, how?: HowToShow) => void
  clear: () => void
  removeColors: () => void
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
          { ...input, projectKey: focusedKey(projectId) ?? projectKey },
          controller.signal
        )
        if (mine === turn)
          useShownStore.setState({
            state: key === null || answer.shown > 0 ? 'shown' : answer.notFound > 0 ? 'missing' : 'unseen',
          })
      } catch (error) {
        if (mine === turn && !isAbort(error))
          useShownStore.setState({ state: 'failed', problem: problemOf(error) })
      }
    },
    [client, projectId, projectKey]
  )

  const show = useCallback(
    ({ key, guids = [], ifcGlobalIds = [] }: ElementToShow, how: HowToShow = { zoom: true }) =>
      void send(key, {
        mode: 'highlight',
        zoom: how.zoom,
        ...(how.window ? { window: how.window } : {}),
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
  const removeColors = useCallback(() => void send(null, COLORS_REMOVED_VIEW_KEPT), [send])
  const toggle = useCallback(
    (element: ElementToShow) => {
      const now = useShownStore.getState()
      if (now.key === element.key && now.state !== 'failed') clear()
      else show(element)
    },
    [clear, show]
  )
  return { show, clear, removeColors, toggle }
}

/** A card that is decided or closed ends what its own presses painted, and leaves alone what anyone else painted. */
export function useHighlightEndsWithCard(projectId: string, cardKey: string, isOver: boolean): void {
  const { removeColors } = useShowElement(projectId)
  const wasOver = useRef(isOver)
  useEffect(() => {
    if (isOver && !wasOver.current && useShownStore.getState().key?.startsWith(`${cardKey}:`)) removeColors()
    wasOver.current = isOver
  }, [isOver, cardKey, removeColors])
}
