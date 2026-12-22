'use client'

import { useState, type JSX } from 'react'
import { ListPlus, TextQuote } from 'lucide-react'
import { ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { SelectionPill, useSelectionReading } from '@/components/ui/selection-pill'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useCoarsePointer } from '../hooks/use-coarse-pointer'
import { selectedExcerpt } from '../lib/selected-excerpt'
import { useChatStore } from '../store'
import { useReadHandedPoints } from '../stores/handed-points-store'
import { HandOverDialog, type HandedOver } from './HandOverDialog'

export function AnswerExcerptAsk({ conversationId }: { conversationId: string | null | undefined }): JSX.Element | null {
  const t = useTranslations(chatCopy)
  const coarse = useCoarsePointer()
  const setComposerExcerpt = useChatStore((state) => state.setComposerExcerpt)
  const { selected, clear, pillRef } = useSelectionReading(selectedExcerpt)

  const projectId = useChatStore((state) => state.projectId)
  useReadHandedPoints(projectId, conversationId)
  const [handing, setHanding] = useState<HandedOver | null>(null)

  if (handing) return <HandOverDialog from={handing} onClose={() => setHanding(null)} />
  if (!selected || !conversationId) return null

  const ask = () => {
    setComposerExcerpt({ conversationId, messageId: selected.messageId, text: selected.text })
    clear()
  }

  return (
    <SelectionPill rect={selected.rect} coarse={coarse} pillRef={pillRef} testId="answer-excerpt-ask">
      <ToolbarTextButton
        data-attr="chat-answer-excerpt-ask"
        className="text-foreground gap-1.5 px-2"
        onPointerDown={(event) => event.preventDefault()}
        onClick={ask}
      >
        <TextQuote className="size-3.5" aria-hidden="true" />
        {t('answerExcerpt.ask')}
      </ToolbarTextButton>
      {projectId && (
        <ToolbarTextButton
          data-attr="answer-excerpt-hand-over"
          data-testid="answer-excerpt-hand-over"
          className="text-foreground gap-1.5 px-2"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setHanding({ projectId, conversationId, messageId: selected.messageId, text: selected.text, passage: true })
            clear()
          }}
        >
          <ListPlus className="size-3.5" aria-hidden="true" />
          {t('answerExcerpt.handOver')}
        </ToolbarTextButton>
      )}
    </SelectionPill>
  )
}
