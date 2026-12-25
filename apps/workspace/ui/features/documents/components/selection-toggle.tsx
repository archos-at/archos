'use client'

import type { JSX, Ref } from 'react'
import { CheckSquare } from 'lucide-react'
import { ReceiptGlyph, ReceiptWord } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'

/** One control for the way in and the way out: the press that began a selection by mistake ends it without moving the pointer. */
export function SelectionToggle({
  ref,
  selecting,
  nothingToPick = false,
  glyphOnPhone = false,
  onPress,
}: {
  ref?: Ref<HTMLButtonElement>
  selecting: boolean
  nothingToPick?: boolean
  glyphOnPhone?: boolean
  onPress?: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const spent = nothingToPick && !selecting
  return (
    <Button
      ref={ref}
      type="button"
      variant="secondary"
      size="sm"
      className="arrives gap-1.5"
      onClick={onPress}
      disabled={spent}
      title={t(spent ? 'selection.nothingToPick' : selecting ? 'selection.done' : 'selection.start')}
      data-testid="selection-start"
    >
      <ReceiptGlyph done={selecting} checkClassName="size-4">
        <CheckSquare className="size-4" aria-hidden />
      </ReceiptGlyph>
      <span className={cn(glyphOnPhone && 'phone:sr-only')}>
        <ReceiptWord done={selecting} word={t('selection.start')} doneWord={t('selection.done')} />
      </span>
    </Button>
  )
}
