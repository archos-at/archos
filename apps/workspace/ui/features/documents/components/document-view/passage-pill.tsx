'use client'

import type { JSX } from 'react'
import { ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { SelectionPill, useSelectionReading } from '@/components/ui/selection-pill'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useCoarsePointer } from '../../hooks/use-coarse-pointer'
import { selectedPassage } from '../../lib/selected-passage'

export function PassagePill({
  documentId,
  onAsk,
}: {
  documentId: string
  onAsk: (passage: { text: string }) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const coarse = useCoarsePointer()
  const { selected, clear, pillRef } = useSelectionReading(selectedPassage)
  if (!selected || selected.documentId !== documentId) return null

  const ask = () => {
    onAsk({ text: selected.text })
    clear()
  }

  return (
    <SelectionPill rect={selected.rect} coarse={coarse} pillRef={pillRef} testId="passage-pill">
      <ToolbarTextButton
        data-attr="passage-ask"
        className="text-foreground px-2"
        onPointerDown={(event) => event.preventDefault()}
        onClick={ask}
      >
        {t('preview.frame.ask')}
      </ToolbarTextButton>
    </SelectionPill>
  )
}
