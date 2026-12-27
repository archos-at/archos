'use client'

import { useEffect, useState, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { CitedPlace } from '../../lib/cited-place'
import { cn } from '@/lib/utils'
import { showCited } from '../lib/page-passages'
import { PAGE_GUTTER } from '../lib/page-surface'

export function CitedPassage({ editor, cited }: { editor: Editor; cited: CitedPlace | null }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const [missing, setMissing] = useState<string | null>(null)
  const key = cited?.key ?? null
  const words = cited?.words ?? null
  useEffect(() => {
    if (editor.isDestroyed) return
    const { transaction, place } = showCited(editor.state, words)
    editor.view.dispatch(transaction)
    setMissing(words !== null && !place ? key : null)
    if (!place) return
    const frame = requestAnimationFrame(() => {
      if (!editor.isDestroyed) editor.view.dom.querySelector('.page-passage-cited')?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, key, words])
  if (missing === null || missing !== key) return null
  return (
    <p role="status" className={cn(PAGE_GUTTER, 'text-muted-foreground pb-3 text-sm')} data-testid="page-cited-missing">
      {t('cited.missing')}
    </p>
  )
}
