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
const MAX_IDS = 2000
const SETTLE_MS = 70
const REST_MS = 280

let turn = 0
let running: AbortController | null = null
let resting: ReturnType<typeof setTimeout> | undefined
let peeking = false
let held: ElementToShow | null = null

export function focusedKey(projectId: string): string | undefined {
  const { focus } = useShownStore.getState()
  return focus?.projectId === projectId ? focus.projectKey : undefined
}

interface HowToShow {
  zoom: boolean
  window?: ShowRequest['window']
}

/** `projectKey` names the model where nothing on the page has said which one is meant. `show` stays until it is ended; `peek` lasts while the pointer rests on a row, then what was shown comes back. */
export function useShowElement(
  projectId: string,
  projectKey?: string
): {
  show: (element: ElementToShow, how?: HowToShow) => void
  clear: () => void
  toggle: (element: ElementToShow) => void
  peek: (element: ElementToShow) => void
  endPeek: () => void
} {
  const client = useCadClient()

  const send = useCallback(
    async (key: string | null, input: Omit<ShowRequest, 'projectKey'>, quiet = false) => {
      const mine = ++turn
      running?.abort()
      const controller = new AbortController()
      running = controller
      if (!quiet) useShownStore.setState({ key, state: 'showing', problem: null })
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
      if (mine !== turn) return
      try {
        const answer = await client.show(
          projectId,
          { ...input, projectKey: focusedKey(projectId) ?? projectKey },
          controller.signal
        )
        if (mine === turn && !quiet)
          useShownStore.setState({
            state: key === null || answer.shown > 0 ? 'shown' : answer.notFound > 0 ? 'missing' : 'unseen',
          })
      } catch (error) {
        if (mine === turn && !quiet && !isAbort(error))
          useShownStore.setState({ state: 'failed', problem: problemOf(error) })
      }
    },
    [client, projectId, projectKey]
  )

  const paint = useCallback(
    ({ key, guids = [], ifcGlobalIds = [] }: ElementToShow, how: HowToShow & { quiet: boolean }) =>
      void send(
        key,
        {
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
        },
        how.quiet
      ),
    [send]
  )
  const wipe = useCallback(
    (quiet: boolean) => void send(null, { mode: 'clear', zoom: false, groups: [] }, quiet),
    [send]
  )
  const hold = useCallback((element: ElementToShow | null) => {
    clearTimeout(resting)
    peeking = false
    held = element
  }, [])
  const show = useCallback(
    (element: ElementToShow, how: HowToShow = { zoom: true }) => {
      hold(element)
      paint(element, { ...how, quiet: false })
    },
    [hold, paint]
  )
  const clear = useCallback(() => {
    hold(null)
    wipe(false)
  }, [hold, wipe])
  const peek = useCallback(
    (element: ElementToShow) => {
      clearTimeout(resting)
      if (useShownStore.getState().key === element.key) return
      resting = setTimeout(() => {
        peeking = true
        paint(element, { zoom: false, quiet: true })
      }, REST_MS)
    },
    [paint]
  )
  const endPeek = useCallback(() => {
    clearTimeout(resting)
    if (!peeking) return
    peeking = false
    if (held && held.key === useShownStore.getState().key) paint(held, { zoom: false, quiet: false })
    else wipe(true)
  }, [paint, wipe])
  const toggle = useCallback(
    (element: ElementToShow) => {
      const now = useShownStore.getState()
      if (now.key === element.key && now.state !== 'failed') clear()
      else show(element)
    },
    [clear, show]
  )
  return { show, clear, toggle, peek, endPeek }
}
