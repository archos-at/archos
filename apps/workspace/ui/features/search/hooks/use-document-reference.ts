'use client'

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'

import type { MentionQuery } from '@/lib/mentions/mention-text'
import type { DocumentHit, SearchHit, SearchKind, SearchScopeQuery } from '@/lib/search/search-wire'
import { isPickKey, pickerKeyDown } from '@/shared/utils/picker-key-down'
import type { ComposerSearchPickerAria, ComposerSearchPickerHandle } from '../components/composer-search-picker'
import { COMPOSER_PICKER_HITS } from '../components/composer-search-picker'
import { paletteHits } from '../components/palette-search'
import { findDocumentReferenceQuery, insertDocumentReference } from '../lib/document-reference'
import { hitHref } from '../lib/search-hrefs'
import { usePaletteSearch, type PaletteSearch } from './use-palette-search'

const DOCUMENTS: readonly SearchKind[] = ['document']

export interface UseDocumentReferenceOptions {
  text: string
  enabled: boolean
  scope: SearchScopeQuery
  onReplaceText: (text: string, caret: number) => void
  onPick: (hit: DocumentHit) => void
}

export interface UseDocumentReferenceResult {
  open: boolean
  query: string
  search: PaletteSearch
  pickerRef: RefObject<ComposerSearchPickerHandle | null>
  aria: ComposerSearchPickerAria
  onAriaChange: (aria: ComposerSearchPickerAria) => void
  syncQuery: (text: string, caret: number) => void
  select: (hit: SearchHit) => void
  handleKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>, onSubmit: () => void) => boolean
  dismiss: () => void
}

export function useDocumentReference({ text, enabled, scope, onReplaceText, onPick }: UseDocumentReferenceOptions): UseDocumentReferenceResult {
  const [range, setRange] = useState<MentionQuery | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [aria, setAria] = useState<ComposerSearchPickerAria>({ listboxId: null, activeOptionId: null })
  const pickerRef = useRef<ComposerSearchPickerHandle>(null)
  const open = enabled && range !== null && !dismissed
  const search = usePaletteSearch(range?.query ?? '', scope, open, { kinds: DOCUMENTS, limit: COMPOSER_PICKER_HITS, surface: 'composer' })
  const { opening } = search

  const syncQuery = useCallback(
    (nextText: string, caret: number) => {
      if (!enabled) return
      const next = findDocumentReferenceQuery(nextText, caret)
      setRange(next)
      if (next === null) setDismissed(false)
    },
    [enabled]
  )

  const select = useCallback(
    (hit: SearchHit) => {
      if (!range || hit.kind !== 'document') return
      opening(hitHref(hit))
      const { text: nextText, caret } = insertDocumentReference(text, range, hit.title ?? hit.name)
      onReplaceText(nextText, caret)
      onPick(hit)
      setRange(null)
      setDismissed(false)
    },
    [range, text, onReplaceText, onPick, opening]
  )

  const dismiss = useCallback(() => setDismissed(true), [])

  const words = range?.query.trim() ?? ''
  const answersTheWords = search.answered === words
  const awaitingAnswer = open && words !== '' && !search.failed && (search.loading || !answersTheWords)
  const movedByReader = useRef(false)
  useEffect(() => {
    movedByReader.current = false
  }, [words])

  const [heldPick, setHeldPick] = useState<{ text: string; withoutHit: () => void } | null>(null)
  useEffect(() => {
    if (heldPick === null || (awaitingAnswer && heldPick.text === text)) return
    setHeldPick(null)
    if (!open || search.failed || heldPick.text !== text) return
    const [first] = paletteHits(search.response, COMPOSER_PICKER_HITS)
    if (first) select(first)
    else heldPick.withoutHit()
  }, [heldPick, awaitingAnswer, text, open, search.failed, search.response, select])

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>, onSubmit: () => void): boolean => {
      if (!open) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        movedByReader.current = true
        setHeldPick(null)
      }
      const rowsAreOfOtherWords = !answersTheWords && !movedByReader.current
      if (awaitingAnswer && rowsAreOfOtherWords && isPickKey(event)) {
        event.preventDefault()
        const submit = event.key === 'Enter' ? onSubmit : () => undefined
        setHeldPick({ text, withoutHit: () => (dismiss(), submit()) })
        return true
      }
      return pickerKeyDown(event, rowsAreOfOtherWords ? null : pickerRef.current, { dismiss, submit: onSubmit })
    },
    [open, text, answersTheWords, awaitingAnswer, dismiss]
  )

  return { open, query: range?.query ?? '', search, pickerRef, aria, onAriaChange: setAria, syncQuery, select, handleKeyDown, dismiss }
}
