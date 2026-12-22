'use client'

import { useState } from 'react'
import type { ChangeOnCard } from '../lib/change-decision'
import { problemOf, type CadProblem } from '../lib/client'
import { useCadClient } from './client-context'

export interface TakeBack {
  working: boolean
  problem: CadProblem | null
  refused: ChangeOnCard | null
  run: () => Promise<void>
}

/** Gives the elements of an applied change their former values. */
export function useTakeBack(
  { id, projectId }: Pick<ChangeOnCard, 'id' | 'projectId'>,
  onDone: () => void | Promise<void>
): TakeBack {
  const client = useCadClient()
  const [working, setWorking] = useState(false)
  const [problem, setProblem] = useState<CadProblem | null>(null)
  const [refused, setRefused] = useState<ChangeOnCard | null>(null)
  const run = async (): Promise<void> => {
    if (working) return
    setWorking(true)
    setProblem(null)
    setRefused(null)
    try {
      const answer = await client.revert(projectId, id)
      if (answer.status === 'refused') setRefused(answer)
      await onDone()
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setWorking(false)
    }
  }
  return { working, problem, refused, run }
}
