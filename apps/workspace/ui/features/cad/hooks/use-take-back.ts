'use client'

import { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'
import type { ChangeOnCard } from '../lib/change-decision'
import { problemOf, type CadProblem } from '../lib/client'
import { useCadClient } from './client-context'

export interface TakeBack {
  problem: CadProblem | null
  refused: ChangeOnCard | null
  run: () => Promise<void>
}

/** Kept outside the card, which is drawn anew while it runs. */
const useTakingBackStore = create<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }))

function mark(id: string, running: boolean): void {
  useTakingBackStore.setState(({ ids }) => {
    if (ids.has(id) === running) return { ids }
    const next = new Set(ids)
    if (running) next.add(id)
    else next.delete(id)
    return { ids: next }
  })
}

/** True from the press until the change says that it was taken back, or that it was not. */
export function useTakingBack({ id, revertedBy }: Pick<ChangeOnCard, 'id' | 'revertedBy'>): boolean {
  const running = useTakingBackStore(({ ids }) => ids.has(id))
  useEffect(() => {
    if (revertedBy) mark(id, false)
  }, [id, revertedBy])
  return running && !revertedBy
}

/** Gives the elements of an applied change their former values. */
export function useTakeBack(
  { id, projectId }: Pick<ChangeOnCard, 'id' | 'projectId'>,
  onDone: () => void | Promise<void>
): TakeBack {
  const client = useCadClient()
  const [problem, setProblem] = useState<CadProblem | null>(null)
  const [refused, setRefused] = useState<ChangeOnCard | null>(null)
  const run = useCallback(async (): Promise<void> => {
    if (useTakingBackStore.getState().ids.has(id)) return
    mark(id, true)
    setProblem(null)
    setRefused(null)
    let taken = false
    try {
      const answer = await client.revert(projectId, id)
      taken = answer.status === 'applied'
      if (answer.status === 'refused') setRefused(answer)
      await onDone()
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      if (!taken) mark(id, false)
    }
  }, [client, id, onDone, projectId])
  return { problem, refused, run }
}
