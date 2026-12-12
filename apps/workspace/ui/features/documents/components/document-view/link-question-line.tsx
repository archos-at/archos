'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { RevisionRequestError } from '../../lib/revision-request'
import {
  answerRevisionQuestion,
  readRevisionQuestion,
  type RevisionQuestionOutcome,
  type RevisionQuestionView,
} from '../../lib/revision-question-client'

const CONFLICT = 409

type Answering = 'busy' | 'failed'

const noted = (all: ReadonlyMap<string, Answering>, id: string, now: Answering | null): ReadonlyMap<string, Answering> => {
  const next = new Map(all)
  if (now) next.set(id, now)
  else next.delete(id)
  return next
}

export interface RevisionQuestionState {
  question: RevisionQuestionView | null
  busy: boolean
  failed: boolean
  answer: (answer: 'yes' | 'no') => Promise<void>
}

/** Whether this plan is a new Fassung of an earlier one, asked once on the plan; „Nein“ is kept, so the pair is never asked again. */
export function useRevisionQuestion({
  documentId,
  enabled,
  onAnswered,
}: {
  documentId: string
  enabled: boolean
  onAnswered: (answer: 'yes' | 'no', outcome: RevisionQuestionOutcome, stillShown: boolean) => void
}): RevisionQuestionState {
  const [read, setRead] = useState<{ documentId: string; question: RevisionQuestionView | null } | null>(null)
  const [answering, setAnswering] = useState<ReadonlyMap<string, Answering>>(new Map())
  const shown = useRef(documentId)
  useEffect(() => {
    shown.current = documentId
  }, [documentId])

  const load = useCallback(async () => {
    const question = await readRevisionQuestion(documentId)
    if (shown.current === documentId) setRead({ documentId, question })
  }, [documentId])

  useEffect(() => {
    setAnswering((all) => (all.get(documentId) === 'failed' ? noted(all, documentId, null) : all))
    if (!enabled) return
    void load().catch(() => {})
  }, [documentId, enabled, load])

  const question = read?.documentId === documentId ? read.question : null
  const answer = useCallback(
    async (said: 'yes' | 'no') => {
      if (!question) return
      setAnswering((all) => noted(all, documentId, 'busy'))
      let failed = false
      try {
        const outcome = await answerRevisionQuestion(documentId, question.older.id, said)
        const stillShown = shown.current === documentId
        if (!outcome.answered.some((pair) => pair.newerId === documentId)) {
          await load().catch(() => {})
          return
        }
        if (stillShown) setRead({ documentId, question: null })
        onAnswered(said, outcome, stillShown)
      } catch (error) {
        if (error instanceof RevisionRequestError && error.status === CONFLICT) await load().catch(() => {})
        else failed = true
      } finally {
        setAnswering((all) => noted(all, documentId, failed ? 'failed' : null))
      }
    },
    [documentId, question, load, onAnswered]
  )

  const now = answering.get(documentId)
  return { question, busy: now === 'busy', failed: now === 'failed', answer }
}

export function LinkQuestionLine({ state }: { state: RevisionQuestionState }): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const { question, busy, failed, answer } = state
  if (!question) return null
  const others = question.sheets.length - 1
  const words =
    question.basis === 'upload'
      ? t('link.chosen', { name: question.older.filename })
      : others > 0
        ? t('link.questionSet', { name: question.older.filename, count: others })
        : t('link.question', { name: question.older.filename })
  return (
    <div
      role="group"
      aria-label={words}
      data-testid="revision-link-question"
      className="bg-card/95 rounded-control pointer-events-auto flex max-w-full flex-wrap items-center gap-2 py-1 pr-1 pl-3 text-sm shadow-sm backdrop-blur-sm"
    >
      <span className="text-foreground min-w-0 truncate">{words}</span>
      <span className="flex shrink-0 items-center gap-1">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void answer('yes')}
          data-attr="revision-link-question-yes"
        >
          {t('link.yes')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void answer('no')}
          data-attr="revision-link-question-no"
        >
          {t('link.no')}
        </Button>
      </span>
      {failed && (
        <span role="alert" className="text-feedback-danger w-full pb-1 text-xs">
          {t('link.failed')}
        </span>
      )}
    </div>
  )
}
