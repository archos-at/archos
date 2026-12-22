'use client'

import { useState } from 'react'
import type { StoredQuestion } from '@/lib/conversations/message-prompt'
import { answersAsReply } from '../lib/question-reply'
import { openQuestionIn } from '../lib/turn-selectors'
import { useChatStore } from '../store'

interface QuestionDraft {
  picked: readonly string[]
  files: readonly string[]
  own: string
}

const EMPTY: QuestionDraft = { picked: [], files: [], own: '' }

interface AgentQuestionsInput {
  viewerId: string | null | undefined
  respond: (reply: string) => void
  skipped: string
  isAttached: (fileName: string) => boolean
}

export interface OpenQuestions {
  id: string
  asked: StoredQuestion
  at: number
  total: number
  draft: QuestionDraft
  files: readonly string[]
  isAnswered: (own: string) => boolean
  pick: (option: string, own: string) => string | null
  addFiles: (names: readonly string[]) => void
  goTo: (index: number, own: string) => string
  answer: (own: string) => string | null
  skip: () => string | null
  skipRest: (own: string) => void
}

/** The question the agent waits on, as the composer answers it. A step returns the own words of the question it leads to, or null once everything is sent. */
export function useAgentQuestions({ viewerId, respond, skipped, isAttached }: AgentQuestionsInput): OpenQuestions | null {
  const prompt = useChatStore((state) => {
    const messages = state.currentConversation?.messages
    const open = openQuestionIn(messages)
    return open ? messages?.findLast((message) => message.promptId === open.interactionId) : undefined
  })
  const [progress, setProgress] = useState<{ id: string; at: number; drafts: readonly QuestionDraft[] } | null>(null)

  const questions = prompt?.promptQuestions
  if (!prompt || !questions?.length || (prompt.promptFor && prompt.promptFor !== viewerId)) return null

  const { at, drafts } = progress?.id === prompt.id ? progress : { at: 0, drafts: questions.map(() => EMPTY) }
  const asked = questions[at]
  const draft = drafts[at]

  const attached = (entry: QuestionDraft): string[] => entry.files.filter(isAttached)
  const said = (entry: QuestionDraft): string => [...entry.picked, ...attached(entry), entry.own.trim()].filter(Boolean).join(', ')
  const keep = (entry: QuestionDraft): QuestionDraft[] => drafts.map((before, index) => (index === at ? entry : before))
  const send = (all: readonly QuestionDraft[]): null => {
    respond(answersAsReply(questions.map(({ question }, index) => ({ question, answer: said(all[index]) || skipped }))))
    return null
  }
  const show = (index: number, all: readonly QuestionDraft[]): string => {
    setProgress({ id: prompt.id, at: index, drafts: all })
    return all[index].own
  }
  const next = (all: readonly QuestionDraft[]): string | null =>
    at + 1 < questions.length ? show(at + 1, all) : send(all)

  return {
    id: prompt.id,
    asked,
    at,
    total: questions.length,
    draft,
    files: attached(draft),
    isAnswered: (own) => said({ ...draft, own }) !== '',
    pick: (option, own) => {
      if (!asked.multiSelect) return next(keep({ ...EMPTY, picked: [option] }))
      const picked = draft.picked.includes(option)
        ? draft.picked.filter((entry) => entry !== option)
        : [...draft.picked, option]
      return show(at, keep({ ...draft, picked, own }))
    },
    addFiles: (names) => {
      setProgress((before) => {
        const held = before?.id === prompt.id ? before : { id: prompt.id, at, drafts }
        return {
          ...held,
          drafts: held.drafts.map((entry, index) =>
            index === held.at ? { ...entry, files: [...new Set([...entry.files, ...names])] } : entry
          ),
        }
      })
    },
    goTo: (index, own) => show(index, keep({ ...draft, own })),
    answer: (own) =>
      next(keep(asked.multiSelect || !own.trim() ? { ...draft, own } : { ...draft, picked: [], own })),
    skip: () => next(keep(EMPTY)),
    skipRest: (own) => void send(keep({ ...draft, own })),
  }
}
