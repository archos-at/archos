'use client'

import type { StoredQuestion } from '@/lib/conversations/message-prompt'
import { answersAsReply } from '../lib/question-reply'
import { type QuestionDraft, type QuestionProgress, keepProgress, useQuestionProgress } from './question-progress'

const EMPTY: QuestionDraft = { picked: [], files: [], own: '' }

type Attached = (fileName: string) => boolean

export interface OpenQuestions {
  id: string
  asked: StoredQuestion
  at: number
  total: number
  draft: QuestionDraft
  files: readonly string[]
  isAnswered: boolean
  /** A file named in an answer did not arrive. */
  missesFile: boolean
  write: (own: string) => void
  addFiles: (names: readonly string[]) => void
  goTo: (index: number) => void
  goToWords: (sought: (own: string) => boolean) => void
  /** These lead to the next question, or answer the whole reply once none is left. */
  pick: (option: string) => string | null
  answer: () => string | null
  skip: () => string | null
  skipRest: () => string
  reply: (isAttached?: Attached) => string
  forget: () => void
}

export interface Asking {
  id: string
  questions: readonly StoredQuestion[]
}

interface QuestionDraftsInput {
  asking: Asking | null
  skipped: string
  isAttached: Attached
}

/** What the person has answered so far, one question at a time, and the reply it becomes. */
export function useQuestionDrafts({ asking, skipped, isAttached }: QuestionDraftsInput): OpenQuestions | null {
  const kept = useQuestionProgress((state) => (asking ? state.open[asking.id] : undefined))
  if (asking === null) return null
  const { id, questions } = asking

  const usable = (progress: QuestionProgress | undefined): QuestionProgress =>
    progress?.drafts.length === questions.length ? progress : { at: 0, drafts: questions.map(() => EMPTY) }
  const now = (): QuestionProgress => usable(useQuestionProgress.getState().open[id])
  const change = (edit: (draft: QuestionDraft, asked: StoredQuestion) => QuestionDraft): void => {
    const { at, drafts } = now()
    keepProgress(id, { at, drafts: drafts.map((draft, index) => (index === at ? edit(draft, questions[index]) : draft)) })
  }
  const goTo = (at: number): void => keepProgress(id, { ...now(), at })

  const said = (draft: QuestionDraft, attached: Attached): string =>
    [...draft.picked, ...draft.files.filter(attached), draft.own.trim()].filter(Boolean).join(', ')
  const reply = (attached: Attached = isAttached): string =>
    answersAsReply(now().drafts.map((draft, index) => ({ question: questions[index].question, answer: said(draft, attached) || skipped })))
  const next = (): string | null => {
    const { at } = now()
    if (at + 1 === questions.length) return reply()
    goTo(at + 1)
    return null
  }

  const { at, drafts } = usable(kept)
  const draft = drafts[at]
  return {
    id,
    asked: questions[at],
    at,
    total: questions.length,
    draft,
    files: draft.files.filter(isAttached),
    isAnswered: said(draft, isAttached) !== '',
    missesFile: drafts.some(({ files }) => !files.every(isAttached)),
    write: (own) => change((before) => ({ ...before, own })),
    addFiles: (names) => change((before) => ({ ...before, files: [...new Set([...before.files, ...names])] })),
    goTo,
    goToWords: (sought) => {
      const index = now().drafts.findIndex(({ own }) => sought(own))
      if (index >= 0) goTo(index)
    },
    pick: (option) => {
      const several = questions[now().at].multiSelect === true
      change((before) => {
        if (!several) return { ...before, picked: [option] }
        const without = before.picked.filter((entry) => entry !== option)
        return { ...before, picked: without.length < before.picked.length ? without : [...without, option] }
      })
      return several ? null : next()
    },
    answer: () => {
      change((before, asked) => (asked.multiSelect || !before.own.trim() ? before : { ...before, picked: [] }))
      return next()
    },
    skip: () => {
      change(() => EMPTY)
      return next()
    },
    skipRest: () => reply(),
    reply,
    forget: () => keepProgress(id, null),
  }
}
