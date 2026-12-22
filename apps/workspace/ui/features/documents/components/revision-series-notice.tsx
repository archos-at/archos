'use client'

import type { JSX } from 'react'
import { History } from 'lucide-react'
import { SuggestionPanel } from '@/components/ui/suggestion-panel'
import type { FileItem } from '../file-types'
import { QuestionAnswers, useRevisionQuestion } from './document-view/link-question-line'
import { useQuestionWords } from './revision-question-words'

/** One question over the folder for all sheets that lie in it in several states nobody confirmed. */
export function RevisionSeriesNotice({ files, onChanged }: { files: readonly FileItem[]; onChanged: () => void }): JSX.Element | null {
  const open = files.filter((file) => file.revision?.newest?.standing === 'open')
  const asked = open.at(0)
  const generation = open.map((file) => `${file.id}:${file.revision?.newest?.id}`).join('|')
  const state = useRevisionQuestion({ documentId: asked?.id ?? '', enabled: asked !== undefined, generation, onAnswered: onChanged, onUndone: onChanged })
  const wordsOf = useQuestionWords()
  if (!asked || !state.question || state.question.doubts.length > 0) return null
  const words = wordsOf(state.question)
  return (
    <SuggestionPanel aria-label={words} data-testid="revision-series-notice">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-0.5 text-sm">
        <span className="flex min-w-0 flex-[1_1_16rem] items-start gap-2">
          <History className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="text-foreground min-w-0 [overflow-wrap:anywhere]">{words}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1">
          <QuestionAnswers state={state} question={state.question} documentId={asked.id} />
        </span>
      </div>
    </SuggestionPanel>
  )
}
