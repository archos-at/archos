'use client'

import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { printedRevisionCode } from '@/lib/documents/revision-facts'
import type { FileItem } from '../../file-types'
import { useRevisionUndo } from '../../hooks/use-revision-undo'
import { asksWhichIsNewer, useQuestionWords } from '../revision-question-words'
import { RevisionRequestError } from '../../lib/revision-request'
import {
  answerRevisionQuestion,
  readRevisionQuestion,
  type RevisionQuestionOutcome,
  type RevisionQuestionSaid,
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
  answer: (answer: RevisionQuestionSaid) => Promise<void>
}

/** Whether this plan is a new Fassung of an earlier one, asked once on the plan; „Nein“ is kept, so the pair is never asked again. */
export function useRevisionQuestion({
  documentId,
  enabled,
  generation = '',
  onAnswered,
  onUndone,
}: {
  documentId: string
  enabled: boolean
  /** Changes when what the question rests on did, so it is read again. */
  generation?: string
  onAnswered: (answer: RevisionQuestionSaid, outcome: RevisionQuestionOutcome, stillShown: boolean) => void
  onUndone: (revisions: RevisionQuestionOutcome['revisions']) => void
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
  }, [documentId, enabled, generation, load])

  const offerUndo = useRevisionUndo()
  const question = read?.documentId === documentId ? read.question : null
  const answer = useCallback(
    async (said: RevisionQuestionSaid) => {
      if (!question) return
      setAnswering((all) => noted(all, documentId, 'busy'))
      let failed = false
      try {
        const outcome = await answerRevisionQuestion(documentId, question.older.id, said)
        const stillShown = shown.current === documentId
        if (outcome.answered.length === 0) {
          await load().catch(() => {})
          return
        }
        if (stillShown) setRead({ documentId, question: null })
        onAnswered(said, outcome, stillShown)
        offerUndo(said, outcome, (revisions) => {
          onUndone(revisions)
          if (shown.current === documentId) void load().catch(() => {})
        })
      } catch (error) {
        if (error instanceof RevisionRequestError && error.status === CONFLICT) await load().catch(() => {})
        else failed = true
      } finally {
        setAnswering((all) => noted(all, documentId, failed ? 'failed' : null))
      }
    },
    [documentId, question, load, onAnswered, onUndone, offerUndo]
  )

  const now = answering.get(documentId)
  return { question, busy: now === 'busy', failed: now === 'failed', answer }
}

export function LinkQuestionLine({
  state,
  file,
  onOpenDocument,
}: {
  state: RevisionQuestionState
  file: Pick<FileItem, 'id' | 'revisionFacts' | 'revision'>
  onOpenDocument?: (documentId: string) => void
}): JSX.Element | null {
  const t = useTranslations(documentChangesCopy)
  const wordsOf = useQuestionWords()
  const { question } = state
  if (!question) return null
  const words = wordsOf(question, { documentId: file.id, index: printedRevisionCode(file.revisionFacts?.revision) })
  const newest = file.revision?.newest
  return (
    <div
      role="group"
      aria-label={words}
      data-testid="revision-link-question"
      className="arrives bg-card/95 rounded-control pointer-events-auto flex max-w-full flex-wrap items-center gap-2 py-1 pr-1 pl-3 text-sm shadow-sm backdrop-blur-sm"
    >
      <span className="text-foreground min-w-0 [overflow-wrap:anywhere]">{words}</span>
      <span className="flex flex-wrap items-center gap-1">
        {newest && onOpenDocument && (
          <Button type="button" size="sm" variant="secondary" onClick={() => onOpenDocument(newest.id)} data-attr="revision-link-question-open">
            {t('link.open', {
              newest: newest.index ? t('chip.index', { index: newest.index }) : t('link.named', { name: newest.filename }),
            })}
          </Button>
        )}
        <QuestionAnswers state={state} question={question} documentId={file.id} />
      </span>
    </div>
  )
}

export function QuestionAnswers({
  state,
  question,
  documentId,
}: {
  state: RevisionQuestionState
  question: RevisionQuestionView
  documentId: string
}): JSX.Element {
  const t = useTranslations(documentChangesCopy)
  const { busy, failed, answer } = state
  const press = (said: RevisionQuestionSaid, label: string, variant: 'secondary' | 'ghost'): JSX.Element => (
    <Button
      key={said}
      type="button"
      size="sm"
      variant={variant}
      disabled={busy}
      onClick={() => void answer(said)}
      data-attr={`revision-link-question-${said}`}
    >
      {label}
    </Button>
  )
  const isNewer = question.sheets[0]?.newerId === documentId
  const presses = asksWhichIsNewer(question, documentId)
    ? [
        ...(isNewer || question.reversible ? [press(isNewer ? 'yes' : 'reversed', t('link.thisNewer'), 'secondary')] : []),
        ...(!isNewer || question.reversible ? [press(isNewer ? 'reversed' : 'yes', t('link.otherNewer'), 'secondary')] : []),
        press('no', t('link.different'), 'ghost'),
      ]
    : [press('yes', t('link.yes'), 'secondary'), press('no', t('link.no'), 'ghost')]
  return (
    <>
      {presses}
      {failed && (
        <span role="alert" className="arrives text-feedback-danger w-full pb-1 text-xs">
          {t('link.failed')}
        </span>
      )}
    </>
  )
}
