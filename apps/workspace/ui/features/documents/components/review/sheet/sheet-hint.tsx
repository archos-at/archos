'use client'

import { useEffect, useState, type JSX } from 'react'
import { FloatingNote } from '@/components/ui/floating-toolbar'
import { useTranslations } from '@/i18n'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'

export const SHEET_HINT_KEY = 'review.sheetHintSeen'

function hintSeen(): boolean {
  try {
    return window.localStorage.getItem(SHEET_HINT_KEY) === '1'
  } catch {
    return true
  }
}

function rememberHint(): void {
  try {
    window.localStorage.setItem(SHEET_HINT_KEY, '1')
  } catch {
    return
  }
}

export function useSheetHint(succeeded: boolean): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    setShown(!hintSeen())
  }, [])
  useEffect(() => {
    if (!succeeded) return
    rememberHint()
    setShown(false)
  }, [succeeded])
  return shown
}

export function SheetHint({ touch }: { touch: boolean }): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  return (
    <FloatingNote role="note" data-testid="sheet-hint" className="rounded-full px-3 text-center text-pretty">
      {t(touch ? 'hint.touch' : 'hint.pointer')}
    </FloatingNote>
  )
}
