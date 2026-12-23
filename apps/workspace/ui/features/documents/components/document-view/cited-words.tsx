'use client'

import { useEffect, useState, type JSX, type RefObject } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { CitedPlace } from '../../lib/cited-place'
import { findCitedWords } from '../../lib/cited-words'
import { rangeOf, textNodesOf } from '../../lib/passage-anchor'

const CITED = 'passage-cited'

export function CitedWords({ cited, sourceRef }: { cited: CitedPlace; sourceRef: RefObject<HTMLElement | null> }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const [missing, setMissing] = useState(false)
  const { key, words } = cited
  useEffect(() => {
    const root = sourceRef.current
    const span = root && findCitedWords(textNodesOf(root).text, words)
    const range = root && span ? rangeOf(root, span) : null
    setMissing(!range)
    if (!range) return
    range.startContainer.parentElement?.scrollIntoView?.({ block: 'center' })
    if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return
    CSS.highlights.set(CITED, new Highlight(range))
    return () => void CSS.highlights.delete(CITED)
  }, [key, words, sourceRef])
  if (!missing) return null
  return (
    <p role="status" className="text-muted-foreground mb-2 px-1 text-sm" data-testid="cited-words-missing">
      {t('preview.citedMissing')}
    </p>
  )
}
