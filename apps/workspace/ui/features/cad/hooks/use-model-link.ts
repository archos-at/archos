'use client'

import { useCallback, useRef, useState } from 'react'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { CadModelView } from '@/lib/cad/wire'
import { problemOf, type CadProblem } from '../lib/client'
import { useCadClient } from './client-context'

export interface SameModelQuestion {
  projectId: string
  models: CadSharedModelView[]
}

export interface ModelLink {
  /** What is being linked right now: a project, a model of it, or a mark of the caller's own. */
  busy: string | null
  problem: CadProblem | null
  question: SameModelQuestion | null
  linkTo: (mark: string, findProject: () => Promise<string>) => Promise<void>
  /** Stays linked, and its state stays with this person. */
  keepToMyself: () => Promise<void>
  answer: (sameModelAs: string | null) => Promise<void>
  goBack: () => void
}

export const A_NEW_MODEL = 'new-model'
export const NOT_SHARED = 'not-shared'

/** A model shared from a server names itself; a file opened under a new name or place does not, so the person is asked. */
const namesItself = (model: CadModelView): boolean => model.projectKind === 'teamwork'

export function useModelLink(model: CadModelView, onLinked: (projectId: string) => unknown, personSaysShares?: boolean): ModelLink {
  const answered = personSaysShares === undefined ? {} : { shares: personSaysShares }
  const client = useCadClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<CadProblem | null>(null)
  const [question, setQuestion] = useState<SameModelQuestion | null>(null)
  const running = useRef(false)

  const run = useCallback(async (mark: string, work: () => Promise<void>): Promise<void> => {
    if (running.current) return
    running.current = true
    setBusy(mark)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      running.current = false
      setBusy(null)
    }
  }, [])

  const linkTo = (mark: string, findProject: () => Promise<string>): Promise<void> =>
    run(mark, async () => {
      const projectId = await findProject()
      const asks = !namesItself(model) && (model.linkedProjectId !== projectId || model.linkedModelId === null)
      const models = asks ? await client.models(projectId) : []
      if (models.length > 0) return setQuestion({ projectId, models })
      await client.link(projectId, model.projectKey, personSaysShares === undefined ? undefined : answered)
      await onLinked(projectId)
    })

  const answer = (sameModelAs: string | null): Promise<void> =>
    run(sameModelAs ?? A_NEW_MODEL, async () => {
      if (!question) return
      const choice = { ...(sameModelAs && { sameModelAs }), ...answered }
      await client.link(question.projectId, model.projectKey, Object.keys(choice).length > 0 ? choice : undefined)
      await onLinked(question.projectId)
      setQuestion(null)
    })

  const keepToMyself = (): Promise<void> =>
    run(NOT_SHARED, async () => {
      if (!model.linkedProjectId) return
      await client.link(model.linkedProjectId, model.projectKey, { shares: false })
      await onLinked(model.linkedProjectId)
    })

  const goBack = (): void => {
    setProblem(null)
    setQuestion(null)
  }
  return { busy, problem, question, linkTo, answer, keepToMyself, goBack }
}
