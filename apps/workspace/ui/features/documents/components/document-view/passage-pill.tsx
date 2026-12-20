'use client'

import type { JSX } from 'react'
import { ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { SelectionPill, useSelectionReading } from '@/components/ui/selection-pill'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { Passage } from '@/lib/annotations/passage-wire'
import { useCoarsePointer } from '../../hooks/use-coarse-pointer'
import { selectedPassage } from '../../lib/selected-passage'

const keepSelection = (event: { preventDefault: () => void }) => event.preventDefault()

/** What a selection of a text's words offers, as the frame on a page does: an Anmerkung on them, a question about them. */
export function PassagePill({
  documentId,
  onAsk,
  onMark,
  container,
}: {
  documentId: string
  container: HTMLElement | null
  onAsk: ((passage: { text: string }) => void) | null
  onMark: ((passage: Passage) => void) | null
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const coarse = useCoarsePointer()
  const { selected, clear, pillRef } = useSelectionReading(selectedPassage)
  if (!selected || selected.documentId !== documentId) return null
  const quote = selected.quote
  if (!onAsk && !(onMark && quote)) return null

  return (
    <SelectionPill rect={selected.rect} coarse={coarse} pillRef={pillRef} testId="passage-pill" container={container}>
      {onMark && quote && (
        <ToolbarTextButton
          data-attr="passage-annotate"
          className="text-foreground px-2"
          onPointerDown={keepSelection}
          onClick={() => {
            onMark(quote)
            clear()
          }}
        >
          {t('preview.frame.annotate')}
        </ToolbarTextButton>
      )}
      {onAsk && (
        <ToolbarTextButton
          data-attr="passage-ask"
          className="text-foreground px-2"
          onPointerDown={keepSelection}
          onClick={() => {
            onAsk({ text: selected.text })
            clear()
          }}
        >
          {t('preview.frame.ask')}
        </ToolbarTextButton>
      )}
    </SelectionPill>
  )
}
